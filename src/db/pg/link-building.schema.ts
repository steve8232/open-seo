import { index, pgTable, text, uniqueIndex } from "drizzle-orm/pg-core";
import { projects } from "./app.schema";

// Postgres mirror of the link_targets table. Column notes: see
// ../link-building.schema.ts.
export const linkTargets = pgTable(
  "link_targets",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["directory", "outreach"] }).notNull(),
    site: text("site").notNull(),
    pageUrl: text("page_url"),
    name: text("name"),
    reason: text("reason").notNull(),
    contactName: text("contact_name"),
    contactEmail: text("contact_email"),
    contactSourceUrl: text("contact_source_url"),
    status: text("status", {
      enum: ["found", "approved", "needs_person", "live", "declined"],
    }).notNull(),
    notes: text("notes"),
    liveUrl: text("live_url"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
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
