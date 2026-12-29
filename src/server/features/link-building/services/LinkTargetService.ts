import { unique } from "remeda";
import { z } from "zod";
import { LinkTargetRepository } from "@/server/features/link-building/repositories/LinkTargetRepository";
import { AppError } from "@/server/lib/errors";
import { formatCount } from "@/shared/format";
import { safeHttpUrl } from "@/shared/safe-url";
import { domainField } from "@/types/schemas/domain";
import {
  LINK_TARGETS_MAX_PER_PROJECT,
  LINK_TARGETS_MAX_PER_SAVE,
  LINK_TARGET_KINDS,
  type LinkTarget,
  type LinkTargetKind,
  type LinkTargetStatus,
  type LinkTargetSummary,
  type NewLinkTarget,
} from "@/types/schemas/link-building";

// Every caller (server function or MCP tool) comes through here. Authorization
// is NOT done here: the caller has already authorized `projectId` and every
// query is scoped to it.

/** The site and page behind a model-supplied address, or null to refuse it. */
function parseAddress(input: string) {
  const trimmed = input.trim();
  // A bare domain has no scheme; anything that names one must be http(s).
  const address = /^[a-z][a-z0-9+.-]*:/i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  if (!safeHttpUrl(address)) return null;
  const url = new URL(address);
  const site = domainField.safeParse(url.hostname);
  if (!site.success) return null;
  const hasPath = url.pathname !== "/" || url.search !== "";
  return { site: site.data, pageUrl: hasPath ? url.href : null };
}

/** A contact is recorded only with where it was found. */
function parseContact(entry: NewLinkTarget) {
  const contactSourceUrl = safeHttpUrl(entry.contactSourceUrl);
  if (!contactSourceUrl) {
    return { contactName: null, contactEmail: null, contactSourceUrl: null };
  }
  const email = z.email().safeParse(entry.contactEmail);
  return {
    contactName: entry.contactName || null,
    contactEmail: email.success ? email.data : null,
    contactSourceUrl,
  };
}

async function saveTargets(
  projectId: string,
  entries: NewLinkTarget[],
): Promise<{
  added: LinkTarget[];
  known: string[];
  refused: { entry: string; reason: string }[];
}> {
  if (entries.length > LINK_TARGETS_MAX_PER_SAVE) {
    throw new AppError(
      "VALIDATION_ERROR",
      `One save takes at most ${formatCount(LINK_TARGETS_MAX_PER_SAVE)} targets; this one has ${formatCount(entries.length)}. Split it and save again.`,
    );
  }

  const known: string[] = [];
  const refused: { entry: string; reason: string }[] = [];
  const candidates = new Map<
    string,
    Omit<LinkTarget, "createdAt" | "updatedAt">
  >();
  for (const entry of entries) {
    const address = parseAddress(entry.url);
    if (!address) {
      refused.push({
        entry: entry.url,
        reason: "Not an http(s) address of a website.",
      });
      continue;
    }
    const key = `${entry.kind} ${address.site}`;
    if (candidates.has(key)) {
      known.push(address.site);
      continue;
    }
    candidates.set(key, {
      id: crypto.randomUUID(),
      projectId,
      kind: entry.kind,
      ...address,
      name: entry.name || null,
      reason: entry.reason,
      ...parseContact(entry),
      status: "found",
      notes: null,
      liveUrl: null,
      approvedAt: null,
      liveAt: null,
      closedAt: null,
    });
  }

  const stored = new Set<string>();
  for (const kind of LINK_TARGET_KINDS) {
    const sites = [...candidates.values()]
      .filter((row) => row.kind === kind)
      .map((row) => row.site);
    if (sites.length === 0) continue;
    const found = await LinkTargetRepository.findSites(projectId, kind, sites);
    for (const site of found) stored.add(`${kind} ${site}`);
  }
  const rows = [];
  for (const [key, row] of candidates) {
    if (stored.has(key)) known.push(row.site);
    else rows.push(row);
  }
  if (rows.length === 0) return { added: [], known, refused };

  // Read-then-write: concurrent saves can both pass at the cap, which is
  // accepted, and the next save refuses.
  const held = await LinkTargetRepository.countTargets(projectId);
  if (held + rows.length > LINK_TARGETS_MAX_PER_PROJECT) {
    throw new AppError(
      "VALIDATION_ERROR",
      `This project holds ${formatCount(held)} link targets and the limit is ${formatCount(LINK_TARGETS_MAX_PER_PROJECT)}, so ${formatCount(rows.length)} more do not fit. Nothing was saved.`,
    );
  }

  const insertedIds = new Set(await LinkTargetRepository.insertTargets(rows));
  known.push(
    ...rows.filter((row) => !insertedIds.has(row.id)).map((row) => row.site),
  );
  const added = await LinkTargetRepository.getTargets(projectId, [
    ...insertedIds,
  ]);
  return { added, known, refused };
}

async function listTargets(
  projectId: string,
  filters: { kind?: LinkTargetKind; status?: LinkTargetStatus },
): Promise<LinkTarget[]> {
  return LinkTargetRepository.listTargets(projectId, filters);
}

async function summarize(
  projectId: string,
  period: { from: string; to: string },
): Promise<LinkTargetSummary> {
  return LinkTargetRepository.summarize(projectId, period);
}

/** The targets for these ids, refusing the call if any is not in the project. */
async function requireTargets(
  projectId: string,
  ids: string[],
): Promise<LinkTarget[]> {
  const targets = await LinkTargetRepository.getTargets(projectId, ids);
  const foundIds = new Set(targets.map((target) => target.id));
  const missing = ids.find((id) => !foundIds.has(id));
  if (missing !== undefined) {
    throw new AppError(
      "NOT_FOUND",
      `No link target ${missing} in this project.`,
    );
  }
  return targets;
}

/** No member has settled this target yet. */
function isWaiting({ status }: LinkTarget) {
  return status === "found" || status === "needs_person";
}

async function approveTargets(
  projectId: string,
  ids: string[],
): Promise<{ approved: number }> {
  const targets = await requireTargets(projectId, unique(ids));
  const waiting = targets.filter(isWaiting).map((target) => target.id);
  if (waiting.length > 0) {
    await LinkTargetRepository.setStatus(
      projectId,
      waiting,
      "approved",
      "approvedAt",
    );
  }
  return { approved: waiting.length };
}

const STAMP_COLUMNS = {
  declined: "closedAt",
  needs_person: null,
  live: "liveAt",
} as const;

async function updateTarget(
  projectId: string,
  id: string,
  patch: {
    notes?: string;
    status?: "declined" | "needs_person" | "live";
    liveUrl?: string;
  },
  by: "member" | "agent",
): Promise<LinkTarget> {
  const [target] = await requireTargets(projectId, [id]);
  const { status, notes, liveUrl } = patch;

  // An agent must not undo what a member settled: an approval, a decline, or a
  // won link that client reports count.
  if (status && by === "agent" && !isWaiting(target)) {
    throw new AppError(
      "VALIDATION_ERROR",
      `This target's status is ${target.status}, so only a member can change it, on the Link building page. Its notes can still be updated. Nothing was changed.`,
    );
  }

  if (liveUrl !== undefined && !safeHttpUrl(liveUrl)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "The live link must be an http(s) address.",
    );
  }
  if (status === "live" && !(liveUrl ?? target.liveUrl)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Add the address of the page that links to the site before marking it live.",
    );
  }

  if (notes !== undefined || liveUrl !== undefined) {
    await LinkTargetRepository.updateTarget(projectId, id, { notes, liveUrl });
  }
  if (status) {
    await LinkTargetRepository.setStatus(
      projectId,
      [id],
      status,
      STAMP_COLUMNS[status],
    );
  }
  const [updated] = await requireTargets(projectId, [id]);
  return updated;
}

export const LinkTargetService = {
  saveTargets,
  listTargets,
  summarize,
  approveTargets,
  updateTarget,
} as const;
