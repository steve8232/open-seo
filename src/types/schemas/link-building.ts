// Shared vocabulary for link targets. The caps are enforced in
// LinkTargetService; Zod at each boundary validates shape only.

export const LINK_TARGET_KINDS = ["directory", "outreach"] as const;
export const LINK_TARGET_STATUSES = [
  "found",
  "approved",
  "needs_person",
  "live",
  "declined",
] as const;

export type LinkTargetKind = (typeof LINK_TARGET_KINDS)[number];
export type LinkTargetStatus = (typeof LINK_TARGET_STATUSES)[number];

export const LINK_TARGETS_MAX_PER_SAVE = 100;
export const LINK_TARGETS_MAX_PER_PROJECT = 5_000;

// In characters. The name limit covers the contact's name too.
export const LINK_TARGET_NAME_MAX = 200;
export const LINK_TARGET_REASON_MAX = 500;
export const LINK_TARGET_NOTES_MAX = 2_000;
export const LINK_TARGET_URL_MAX = 2_048;

export type LinkTarget = {
  id: string;
  projectId: string;
  kind: LinkTargetKind;
  site: string;
  pageUrl: string | null;
  name: string | null;
  reason: string;
  contactName: string | null;
  contactEmail: string | null;
  contactSourceUrl: string | null;
  status: LinkTargetStatus;
  notes: string | null;
  liveUrl: string | null;
  createdAt: string;
  updatedAt: string;
  approvedAt: string | null;
  liveAt: string | null;
  closedAt: string | null;
};

/** A target as proposed, before validation. `url` is the page or the site. */
export type NewLinkTarget = {
  kind: LinkTargetKind;
  url: string;
  name?: string;
  reason: string;
  contactName?: string;
  contactEmail?: string;
  contactSourceUrl?: string;
};

export type LinkTargetSummary = {
  byStatus: Record<LinkTargetStatus, number>;
  inPeriod: { found: number; approved: number; live: number };
  liveLinks: { site: string; liveUrl: string; liveAt: string }[];
};
