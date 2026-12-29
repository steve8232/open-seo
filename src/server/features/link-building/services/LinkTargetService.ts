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
  LINK_TARGET_NAME_MAX,
  LINK_TARGET_NOTES_MAX,
  LINK_TARGET_REASON_MAX,
  LINK_TARGET_URL_MAX,
  type LinkTarget,
  type LinkTargetKind,
  type LinkTargetStatus,
  type LinkTargetSummary,
  type NewLinkTarget,
} from "@/types/schemas/link-building";

// Every caller (server function or MCP tool) comes through here. Authorization
// is NOT done here: the caller has already authorized `projectId` and every
// query is scoped to it.

/** What to say about the first of these values over its limit, or null. */
function overLimit(
  values: [field: string, value: string | undefined, max: number][],
): string | null {
  for (const [field, value, max] of values) {
    if (value && value.length > max) {
      return `${field} is ${formatCount(value.length)} characters; the limit is ${formatCount(max)}.`;
    }
  }
  return null;
}

/** Web text on one line, so a line break in it cannot pass for a new row. */
function oneLine(text = "") {
  return text.replace(/\s+/g, " ").trim();
}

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
  for (const proposed of entries) {
    const entry = {
      ...proposed,
      name: oneLine(proposed.name),
      reason: oneLine(proposed.reason),
      contactName: oneLine(proposed.contactName),
    };
    const address = parseAddress(entry.url);
    if (!address) {
      refused.push({
        entry: entry.url,
        reason: "Not an http(s) address of a website.",
      });
      continue;
    }
    const tooLong = overLimit([
      // The parsed page is what gets stored, and escaping can lengthen it.
      ["url", address.pageUrl ?? entry.url, LINK_TARGET_URL_MAX],
      ["name", entry.name, LINK_TARGET_NAME_MAX],
      ["reason", entry.reason, LINK_TARGET_REASON_MAX],
      ["contactName", entry.contactName, LINK_TARGET_NAME_MAX],
      ["contactSourceUrl", entry.contactSourceUrl, LINK_TARGET_URL_MAX],
    ]);
    if (tooLong) {
      refused.push({ entry: entry.url, reason: tooLong });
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

/** The statuses of a target no member has settled yet. */
const WAITING: LinkTargetStatus[] = ["found", "needs_person"];

/** Approves the targets still waiting; the rest are left alone. */
async function approveTargets(
  projectId: string,
  ids: string[],
): Promise<{ approved: number }> {
  const targetIds = unique(ids);
  await requireTargets(projectId, targetIds);
  const approved = await LinkTargetRepository.setStatus(projectId, targetIds, {
    from: WAITING,
    to: "approved",
  });
  return { approved };
}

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
  if (status && by === "agent" && !WAITING.includes(target.status)) {
    throw new AppError(
      "VALIDATION_ERROR",
      `This target's status is ${target.status}, so only a member can change it, on the Link building page. Its notes can still be updated. Nothing was changed.`,
    );
  }

  const tooLong = overLimit([
    ["The note", notes, LINK_TARGET_NOTES_MAX],
    ["The live link", liveUrl, LINK_TARGET_URL_MAX],
  ]);
  if (tooLong) throw new AppError("VALIDATION_ERROR", tooLong);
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

  if (status) {
    // The rules above were checked against the status just read, so the write
    // holds only while the target still has it.
    const moved = await LinkTargetRepository.setStatus(projectId, [id], {
      from: [target.status],
      to: status,
      notes,
      liveUrl,
    });
    if (moved === 0) {
      throw new AppError(
        "VALIDATION_ERROR",
        "This target changed while you were updating it, so nothing was saved. Refresh the list and try again.",
      );
    }
  } else if (notes !== undefined || liveUrl !== undefined) {
    await LinkTargetRepository.updateTarget(projectId, id, { notes, liveUrl });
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
