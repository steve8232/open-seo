import { z } from "zod";
import { requireLinkBuilding } from "@/server/features/link-building/access";
import { LinkTargetService } from "@/server/features/link-building/services/LinkTargetService";
import { AppError } from "@/server/lib/errors";
import { buildProjectMeta } from "@/server/mcp/context";
import { mcpResponse, truncatePreview } from "@/server/mcp/formatters";
import {
  looseObjectOutputSchema,
  optionalMetaOutputSchema,
} from "@/server/mcp/output-schemas";
import { withMcpProjectAuth } from "@/server/mcp/project-auth";
import { projectIdSchema } from "@/server/mcp/schemas";
import { buildDashboardUrl } from "@/server/mcp/urls";
import { formatCount } from "@/shared/format";
import {
  LINK_TARGETS_MAX_PER_SAVE,
  LINK_TARGET_KINDS,
  LINK_TARGET_NAME_MAX,
  LINK_TARGET_NOTES_MAX,
  LINK_TARGET_REASON_MAX,
  LINK_TARGET_STATUSES,
  LINK_TARGET_URL_MAX,
  type LinkTarget,
} from "@/types/schemas/link-building";

// Link-target tools are free (they touch only the app DB), self-hosted only,
// and scoped to the authorized project. None of them can approve a target or
// mark it live: a member does that on the Link building page.

const linkBuildingPath = (projectId: string) => `/p/${projectId}/link-building`;

const LIST_MAX_ROWS = 200;
const DEFAULT_PERIOD_DAYS = 30;

// ----------------------------------------------------- save_link_targets

const newTargetSchema = z.object({
  kind: z
    .enum(LINK_TARGET_KINDS)
    .describe(
      '"directory" for a site that lists businesses, "outreach" for a site someone would be asked to link from.',
    ),
  url: z
    .string()
    .min(1)
    .describe(
      `The page a link could come from, or the site's domain. Must be a website address (http or https), at most ${formatCount(LINK_TARGET_URL_MAX)} characters.`,
    ),
  name: z
    .string()
    .optional()
    .describe(
      `The site's or publication's name, at most ${LINK_TARGET_NAME_MAX} characters.`,
    ),
  reason: z
    .string()
    .min(1)
    .describe(
      `Why this site is worth a link, in at most ${LINK_TARGET_REASON_MAX} characters. The member reads it to decide.`,
    ),
  contactName: z
    .string()
    .optional()
    .describe(`At most ${LINK_TARGET_NAME_MAX} characters.`),
  contactEmail: z.string().optional(),
  contactSourceUrl: z
    .string()
    .optional()
    .describe(
      `The page where the contact was found, at most ${formatCount(LINK_TARGET_URL_MAX)} characters. Without it the contact name and email are not saved. Never guess an email address.`,
    ),
});

const saveInputSchema = {
  projectId: projectIdSchema,
  targets: z
    .array(newTargetSchema)
    .min(1)
    .describe(
      `Up to ${LINK_TARGETS_MAX_PER_SAVE} targets. Split a longer list into several calls. A target with a value over its limit is refused and the rest are saved.`,
    ),
} as const;

const saveOutputSchema = z.looseObject({
  addedCount: z.number(),
  knownCount: z.number(),
  refusedCount: z.number(),
  added: z.array(looseObjectOutputSchema),
  refused: z.array(looseObjectOutputSchema),
  ...optionalMetaOutputSchema,
});

export const saveLinkTargetsTool = {
  name: "save_link_targets",
  config: {
    title: "Save link targets",
    description:
      "Save link building prospects (directories and outreach sites) to a project for a member to approve. Use this whenever you have found sites worth getting a link from. It never contacts anyone and uses no credits. A site the project already holds under the same kind is reported as already known and left unchanged, so saving again is safe.",
    inputSchema: saveInputSchema,
    outputSchema: saveOutputSchema,
    annotations: {
      readOnlyHint: false,
      openWorldHint: false,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(
    async (args: z.infer<z.ZodObject<typeof saveInputSchema>>, context) => {
      await requireLinkBuilding();
      const { added, known, ...saved } = await LinkTargetService.saveTargets(
        args.projectId,
        args.targets,
      );
      // An address can be refused for its length, so don't repeat all of it.
      const refused = saved.refused.map(({ entry, reason }) => ({
        entry: truncatePreview(entry),
        reason,
      }));

      const path = linkBuildingPath(args.projectId);
      return mcpResponse({
        text: [
          `${formatCount(added.length)} added, ${formatCount(known.length)} already known, ${formatCount(refused.length)} refused.`,
          ...refused.map(({ entry, reason }) => `Refused ${entry}: ${reason}`),
          `Review and approve them at ${buildDashboardUrl(context.baseUrl, path)}`,
        ].join("\n"),
        meta: buildProjectMeta(context, args.projectId, path),
        structuredContent: {
          addedCount: added.length,
          knownCount: known.length,
          refusedCount: refused.length,
          added: added.map(({ id, site, kind }) => ({ id, site, kind })),
          refused,
        },
      });
    },
  ),
};

// ----------------------------------------------------- list_link_targets

const listInputSchema = {
  projectId: projectIdSchema,
  kind: z.enum(LINK_TARGET_KINDS).optional().describe("Filters the rows."),
  status: z.enum(LINK_TARGET_STATUSES).optional().describe("Filters the rows."),
  from: z.iso
    .date()
    .optional()
    .describe(
      `First day (YYYY-MM-DD, UTC) of the summary period. Defaults to ${DEFAULT_PERIOD_DAYS} days before "to". Does not filter the rows.`,
    ),
  to: z.iso
    .date()
    .optional()
    .describe(
      "Last day (YYYY-MM-DD, UTC) of the summary period, included. Defaults to now. Does not filter the rows.",
    ),
} as const;

const listOutputSchema = z.looseObject({
  targets: z.array(looseObjectOutputSchema),
  total: z.number(),
  summary: looseObjectOutputSchema,
  period: looseObjectOutputSchema,
  ...optionalMetaOutputSchema,
});

/** The summary period as the inclusive ISO timestamps the service compares. */
function summaryPeriod(from?: string, to?: string) {
  const end = to ? `${to}T23:59:59.999Z` : new Date().toISOString();
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - DEFAULT_PERIOD_DAYS);
  const firstDay = from ?? start.toISOString().slice(0, 10);
  const period = { from: `${firstDay}T00:00:00.000Z`, to: end };
  if (period.from > period.to) {
    throw new AppError(
      "VALIDATION_ERROR",
      `The period starts on ${firstDay}, after it ends on ${end.slice(0, 10)}. Correct "from" or "to".`,
    );
  }
  return period;
}

// The in-app agent reads only the text, so each row carries its id and state.
function targetLine(target: LinkTarget) {
  return [
    `${target.id}  ${target.site}  [${target.kind}, ${target.status}]`,
    target.name,
    target.pageUrl,
    truncatePreview(target.reason, 100),
    target.contactEmail ?? target.contactName,
    target.liveUrl && `live: ${target.liveUrl}`,
    // In full, because update_link_target replaces it. Quoted, so its line
    // breaks survive on the row's one line.
    target.notes && `notes: ${JSON.stringify(target.notes)}`,
  ]
    .filter(Boolean)
    .join(" | ");
}

export const listLinkTargetsTool = {
  name: "list_link_targets",
  config: {
    title: "List link targets",
    description: `List a project's link building targets and summarize progress for a period (default: the last ${DEFAULT_PERIOD_DAYS} days). This is what the link building section of a report reads; also use it to check what is already saved, to get a targetId, or to read a target's notes before changing them. The summary covers all targets whatever the kind and status filters say: current counts by status, how many were found, approved and went live in the period, and the live links. Lists at most ${LIST_MAX_ROWS} rows, newest first. Uses no credits.`,
    inputSchema: listInputSchema,
    outputSchema: listOutputSchema,
    annotations: {
      readOnlyHint: true,
      openWorldHint: false,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(
    async (args: z.infer<z.ZodObject<typeof listInputSchema>>, context) => {
      await requireLinkBuilding();
      const period = summaryPeriod(args.from, args.to);
      const [targets, summary] = await Promise.all([
        LinkTargetService.listTargets(args.projectId, {
          kind: args.kind,
          status: args.status,
        }),
        LinkTargetService.summarize(args.projectId, period),
      ]);
      const listed = targets.slice(0, LIST_MAX_ROWS);

      const { byStatus, inPeriod, liveLinks } = summary;
      const lines = [
        `Now: ${LINK_TARGET_STATUSES.map((status) => `${formatCount(byStatus[status])} ${status}`).join(", ")}.`,
        `From ${period.from.slice(0, 10)} to ${period.to.slice(0, 10)}: ${formatCount(inPeriod.found)} found, ${formatCount(inPeriod.approved)} approved, ${formatCount(inPeriod.live)} went live.`,
        ...liveLinks.map(
          (link) =>
            `Live link: ${link.site} ${link.liveUrl} (${link.liveAt.slice(0, 10)})`,
        ),
        "",
        targets.length > listed.length
          ? `Showing ${formatCount(listed.length)} of ${formatCount(targets.length)} matching targets. Filter by kind or status to see the rest.`
          : `Matching targets: ${formatCount(targets.length)}.`,
        ...listed.map(targetLine),
      ];

      return mcpResponse({
        text: lines.join("\n"),
        meta: buildProjectMeta(
          context,
          args.projectId,
          linkBuildingPath(args.projectId),
        ),
        structuredContent: {
          targets: listed.map((target) => ({
            id: target.id,
            kind: target.kind,
            site: target.site,
            pageUrl: target.pageUrl,
            name: target.name,
            reason: target.reason,
            contactName: target.contactName,
            contactEmail: target.contactEmail,
            contactSourceUrl: target.contactSourceUrl,
            status: target.status,
            liveUrl: target.liveUrl,
            notes: target.notes,
            createdAt: target.createdAt,
          })),
          total: targets.length,
          summary,
          period,
        },
      });
    },
  ),
};

// ---------------------------------------------------- update_link_target

const updateInputSchema = {
  projectId: projectIdSchema,
  targetId: z.string().min(1).describe("Target id from list_link_targets."),
  notes: z
    .string()
    .optional()
    .describe(
      `Replaces the target's existing notes, at most ${formatCount(LINK_TARGET_NOTES_MAX)} characters. Read them with list_link_targets first and include what should be kept.`,
    ),
  status: z
    .enum(["declined", "needs_person"])
    .optional()
    .describe(
      '"declined" drops the target; "needs_person" flags something only a person can do, so say what in notes.',
    ),
} as const;

const updateOutputSchema = z.looseObject({
  targetId: z.string(),
  status: z.string(),
  ...optionalMetaOutputSchema,
});

export const updateLinkTargetTool = {
  name: "update_link_target",
  config: {
    title: "Update link target",
    description:
      "Write a link target's notes, decline it, or flag that it needs a person. It cannot approve a target or mark it live: both happen only on the Link building page. It changes the status only of a target that is found or needs_person; a member changes any other status there. Notes can be written on any target. Call list_link_targets first to find the targetId and read the existing notes, because new notes replace them. Uses no credits.",
    inputSchema: updateInputSchema,
    outputSchema: updateOutputSchema,
    annotations: {
      readOnlyHint: false,
      openWorldHint: false,
      // New notes overwrite the stored ones.
      destructiveHint: true,
    },
  },
  handler: withMcpProjectAuth(
    async (args: z.infer<z.ZodObject<typeof updateInputSchema>>, context) => {
      await requireLinkBuilding();
      const { id, site, status } = await LinkTargetService.updateTarget(
        args.projectId,
        args.targetId,
        { notes: args.notes, status: args.status },
        "agent",
      );

      return mcpResponse({
        text: `Updated ${site} (id ${id}); its status is ${status}.`,
        meta: buildProjectMeta(
          context,
          args.projectId,
          linkBuildingPath(args.projectId),
        ),
        structuredContent: { targetId: id, status },
      });
    },
  ),
};
