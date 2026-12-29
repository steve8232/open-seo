import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  inArray,
  lte,
  sql,
  type Column,
} from "drizzle-orm";
import { chunk } from "remeda";
import { db } from "@/db";
import { rowsPerInsert } from "@/db/bulkInsert";
import { linkTargets } from "@/db/schema";
import type {
  LinkTarget,
  LinkTargetKind,
  LinkTargetStatus,
  LinkTargetSummary,
} from "@/types/schemas/link-building";

// Backing store for link targets. Every query filters on `project_id` as well
// as `id`, because callers authorize the projectId they were given, not the
// child row.

// D1 allows 100 bound parameters per statement; this leaves room for the
// statement's other values.
const IDS_PER_STATEMENT = 80;

async function listTargets(
  projectId: string,
  filters: { kind?: LinkTargetKind; status?: LinkTargetStatus },
): Promise<LinkTarget[]> {
  return db
    .select()
    .from(linkTargets)
    .where(
      and(
        eq(linkTargets.projectId, projectId),
        filters.kind ? eq(linkTargets.kind, filters.kind) : undefined,
        filters.status ? eq(linkTargets.status, filters.status) : undefined,
      ),
    )
    .orderBy(desc(linkTargets.createdAt), asc(linkTargets.id));
}

async function getTargets(
  projectId: string,
  ids: string[],
): Promise<LinkTarget[]> {
  const rows: LinkTarget[] = [];
  for (const some of chunk(ids, IDS_PER_STATEMENT)) {
    rows.push(
      ...(await db
        .select()
        .from(linkTargets)
        .where(
          and(
            eq(linkTargets.projectId, projectId),
            inArray(linkTargets.id, some),
          ),
        )),
    );
  }
  return rows;
}

/** Which of these sites the project already holds under this kind. */
async function findSites(
  projectId: string,
  kind: LinkTargetKind,
  sites: string[],
): Promise<string[]> {
  const found: string[] = [];
  for (const some of chunk(sites, IDS_PER_STATEMENT)) {
    const rows = await db
      .select({ site: linkTargets.site })
      .from(linkTargets)
      .where(
        and(
          eq(linkTargets.projectId, projectId),
          eq(linkTargets.kind, kind),
          inArray(linkTargets.site, some),
        ),
      );
    found.push(...rows.map((row) => row.site));
  }
  return found;
}

async function countTargets(projectId: string): Promise<number> {
  const [row] = await db
    .select({ value: count() })
    .from(linkTargets)
    .where(eq(linkTargets.projectId, projectId));
  return row?.value ?? 0;
}

/** Returns the ids inserted; a site another save got to first is skipped. */
async function insertTargets(
  rows: Omit<LinkTarget, "createdAt" | "updatedAt">[],
): Promise<string[]> {
  const now = new Date().toISOString();
  const values = rows.map((row) => ({
    ...row,
    createdAt: now,
    updatedAt: now,
  }));
  const ids: string[] = [];
  for (const some of chunk(values, rowsPerInsert(linkTargets))) {
    const inserted = await db
      .insert(linkTargets)
      .values(some)
      .onConflictDoNothing()
      .returning({ id: linkTargets.id });
    ids.push(...inserted.map((row) => row.id));
  }
  return ids;
}

async function updateTarget(
  projectId: string,
  id: string,
  patch: { notes?: string; liveUrl?: string },
): Promise<void> {
  await db
    .update(linkTargets)
    .set({ ...patch, updatedAt: new Date().toISOString() })
    .where(and(eq(linkTargets.projectId, projectId), eq(linkTargets.id, id)));
}

const STAMP_COLUMNS = {
  approved: "approvedAt",
  needs_person: null,
  live: "liveAt",
  declined: "closedAt",
} as const;

/**
 * Moves the targets that are still in one of the `from` statuses, and returns
 * how many moved. The check is part of the write, so a change someone else
 * made in the meantime is never overwritten.
 *
 * `approvedAt` and `closedAt` keep the time the status was first reached.
 * `liveAt` restarts each time a target enters live, because an earlier date
 * can be a mistake a member has since undone.
 */
async function setStatus(
  projectId: string,
  ids: string[],
  change: {
    from: LinkTargetStatus[];
    to: keyof typeof STAMP_COLUMNS;
    notes?: string;
    liveUrl?: string;
  },
): Promise<number> {
  const { from, to, notes, liveUrl } = change;
  const now = new Date().toISOString();
  const stampColumn = STAMP_COLUMNS[to];
  const stampValue =
    stampColumn === "liveAt"
      ? sql`case when ${linkTargets.status} = 'live' then ${linkTargets.liveAt} else ${now} end`
      : stampColumn && sql`coalesce(${linkTargets[stampColumn]}, ${now})`;
  const stamp = stampColumn ? { [stampColumn]: stampValue } : {};
  let moved = 0;
  for (const some of chunk(ids, IDS_PER_STATEMENT)) {
    const rows = await db
      .update(linkTargets)
      .set({ status: to, notes, liveUrl, updatedAt: now, ...stamp })
      .where(
        and(
          eq(linkTargets.projectId, projectId),
          inArray(linkTargets.id, some),
          inArray(linkTargets.status, from),
        ),
      )
      .returning({ id: linkTargets.id });
    moved += rows.length;
  }
  return moved;
}

/**
 * Current counts by status, and what happened between `from` and `to`
 * (inclusive ISO timestamps).
 */
async function summarize(
  projectId: string,
  period: { from: string; to: string },
): Promise<LinkTargetSummary> {
  const inProject = eq(linkTargets.projectId, projectId);
  const within = (column: Column) =>
    and(gte(column, period.from), lte(column, period.to));
  const countWithin = async (column: Column) => {
    const [row] = await db
      .select({ value: count() })
      .from(linkTargets)
      .where(and(inProject, within(column)));
    return row?.value ?? 0;
  };

  const [statusRows, found, approved, liveRows] = await Promise.all([
    db
      .select({ status: linkTargets.status, value: count() })
      .from(linkTargets)
      .where(inProject)
      .groupBy(linkTargets.status),
    countWithin(linkTargets.createdAt),
    countWithin(linkTargets.approvedAt),
    db
      .select({
        site: linkTargets.site,
        liveUrl: linkTargets.liveUrl,
        liveAt: linkTargets.liveAt,
      })
      .from(linkTargets)
      .where(
        and(
          inProject,
          eq(linkTargets.status, "live"),
          within(linkTargets.liveAt),
        ),
      )
      .orderBy(asc(linkTargets.liveAt), asc(linkTargets.site)),
  ]);

  const byStatus = {
    found: 0,
    approved: 0,
    needs_person: 0,
    live: 0,
    declined: 0,
  };
  for (const row of statusRows) byStatus[row.status] = row.value;

  const liveLinks = liveRows.flatMap(({ site, liveUrl, liveAt }) =>
    liveUrl && liveAt ? [{ site, liveUrl, liveAt }] : [],
  );
  return {
    byStatus,
    // A link marked live by mistake keeps its date after it leaves live, so
    // the date alone would count it.
    inPeriod: { found, approved, live: liveLinks.length },
    liveLinks,
  };
}

export const LinkTargetRepository = {
  listTargets,
  getTargets,
  findSites,
  countTargets,
  insertTargets,
  updateTarget,
  setStatus,
  summarize,
} as const;
