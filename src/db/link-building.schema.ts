import { index, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { projects } from "./app.schema";

// ============================================================================
// Link targets: sites a project could earn a link from. The agent finds them
// and a member approves them.
// ============================================================================

export const linkTargets = sqliteTable(
  "link_targets",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["directory", "outreach"] }).notNull(),
    // Normalized host.
    site: text("site").notNull(),
    // The page a link would sit on.
    pageUrl: text("page_url"),
    // Site or publication name.
    name: text("name"),
    // Why this site would link.
    reason: text("reason").notNull(),
    contactName: text("contact_name"),
    contactEmail: text("contact_email"),
    // The page the contact was found on.
    contactSourceUrl: text("contact_source_url"),
    status: text("status", {
      enum: ["found", "approved", "needs_person", "live", "declined"],
    }).notNull(),
    notes: text("notes"),
    // The linking page.
    liveUrl: text("live_url"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
    // Stamped when the status is first reached; closedAt is for `declined`.
    approvedAt: text("approved_at"),
    liveAt: text("live_at"),
    closedAt: text("closed_at"),
  },
  (table) => [
    uniqueIndex("link_targets_project_kind_site_idx").on(
      table.projectId,
      table.kind,
      table.site,
    ),
    index("link_targets_project_status_idx").on(table.projectId, table.status),
  ],
);
