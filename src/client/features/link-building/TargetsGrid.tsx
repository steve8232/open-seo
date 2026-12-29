import type { ReactNode } from "react";
import {
  DotsThreeIcon,
  InfoIcon,
  LinkIcon,
  NotePencilIcon,
  ProhibitIcon,
  UserIcon,
} from "@phosphor-icons/react";
import {
  cssVars,
  DataGrid,
  Favicon,
  type GridColumn,
} from "@/client/components/optic";
import { SafeExternalLink } from "@/client/components/SafeExternalLink";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/client/components/ui/dropdown-menu";
import { formatRelativeTime } from "@/client/lib/relative-time";
import type {
  LinkTarget,
  LinkTargetStatus,
} from "@/types/schemas/link-building";

export const STATUS_LABELS: Record<LinkTargetStatus, string> = {
  found: "Found",
  approved: "Approved",
  needs_person: "Needs a person",
  live: "Live",
  declined: "Declined",
};

const STATUS_COLORS: Record<LinkTargetStatus, string> = {
  found: "var(--o-ink-3)",
  approved: "var(--o-info)",
  needs_person: "var(--o-warn)",
  live: "var(--o-good)",
  declined: "var(--o-ink-4)",
};

export type TargetAction =
  | "declined"
  | "needs_person"
  | "live"
  | "notes"
  | "details";

const nil = <span className="o-nil">–</span>;

// Truncates like text, with the icon after the label.
const linkClass =
  "block truncate text-(--o-ink-2) underline-offset-3 hover:underline [&>svg]:ml-1 [&>svg]:inline";

/** Two lines in one cell: the thing, then a quieter detail under it. */
function TwoLines({ first, second }: { first: ReactNode; second?: ReactNode }) {
  return (
    <span className="flex min-w-0 flex-col leading-5">
      <span className="truncate">{first}</span>
      {second ? (
        <span className="min-w-0 truncate text-xs leading-4 text-(--o-ink-3)">
          {second}
        </span>
      ) : null}
    </span>
  );
}

function pagePath(pageUrl: string) {
  const { pathname, search } = new URL(pageUrl);
  return pathname + search;
}

function Contact({ target }: { target: LinkTarget }) {
  const { contactName, contactEmail, contactSourceUrl } = target;
  if (!contactSourceUrl) return <span className="o-nil">None found</span>;
  const source = (
    <SafeExternalLink
      url={contactSourceUrl}
      label="Source"
      className={linkClass}
    />
  );
  return (
    <span title={[contactName, contactEmail].filter(Boolean).join(", ")}>
      {contactName && contactEmail ? (
        // The email keeps a line to itself: it is what the member checks.
        <TwoLines
          first={
            <span className="flex min-w-0 gap-2">
              <span className="truncate">{contactName}</span>
              <span className="shrink-0">{source}</span>
            </span>
          }
          second={contactEmail}
        />
      ) : (
        <TwoLines
          first={contactName ?? contactEmail ?? source}
          second={contactName || contactEmail ? source : null}
        />
      )}
    </span>
  );
}

const columns: GridColumn<LinkTarget>[] = [
  {
    id: "site",
    header: "Site",
    width: "minmax(104px, 1.6fr)",
    cell: (target) => (
      <span
        className="flex min-w-0 items-center gap-2.5"
        title={[target.name, target.site].filter(Boolean).join(", ")}
      >
        <span className="shrink-0">
          <Favicon domain={target.site} />
        </span>
        <TwoLines
          first={
            <span className="font-medium">{target.name ?? target.site}</span>
          }
          second={target.name ? target.site : null}
        />
      </span>
    ),
  },
  {
    id: "page",
    header: "Page",
    width: "minmax(100px, 0.8fr)",
    hideBelow: 860,
    cell: ({ pageUrl }) =>
      pageUrl ? (
        <span title={pageUrl}>
          <SafeExternalLink
            url={pageUrl}
            label={pagePath(pageUrl)}
            className={linkClass}
          />
        </span>
      ) : (
        nil
      ),
  },
  {
    id: "why",
    header: "Why",
    width: "minmax(180px, 1.7fr)",
    hideBelow: 560,
    // A note takes the reason's second line, and opens in full from the row's details.
    cell: ({ reason, notes }) =>
      notes ? (
        <TwoLines
          first={
            <span className="text-(--o-ink-2)" title={reason}>
              {reason}
            </span>
          }
          second={<span title={notes}>Note: {notes}</span>}
        />
      ) : (
        <span
          className="line-clamp-2 leading-5 whitespace-normal text-(--o-ink-2)"
          title={reason}
        >
          {reason}
        </span>
      ),
  },
  {
    id: "contact",
    header: "Contact",
    width: "minmax(160px, 1.3fr)",
    hideBelow: 720,
    cell: (target) => <Contact target={target} />,
  },
  {
    id: "status",
    header: "Status",
    width: "136px",
    cell: ({ status, liveUrl }) => (
      <span className="flex items-center gap-2">
        <span
          className="o-dot"
          style={cssVars({ "--c": STATUS_COLORS[status] })}
          aria-hidden
        />
        {STATUS_LABELS[status]}
        {status === "live" && liveUrl ? (
          <span title={liveUrl}>
            <SafeExternalLink
              url={liveUrl}
              label="Open"
              className={linkClass}
            />
          </span>
        ) : null}
      </span>
    ),
  },
  {
    id: "found",
    header: "Found",
    width: "124px",
    align: "end",
    hideBelow: 960,
    cell: ({ createdAt }) => (
      <time
        className="text-(--o-ink-3)"
        dateTime={createdAt}
        title={new Date(createdAt).toLocaleString()}
      >
        {formatRelativeTime(createdAt)}
      </time>
    ),
  },
];

export function TargetsGrid({
  targets,
  loading,
  selection,
  readOnly,
  onAction,
}: {
  targets: LinkTarget[];
  loading: boolean;
  /** Left out for viewers. */
  selection?: { selected: Set<string>; onChange: (next: Set<string>) => void };
  /** Viewers' one row action is "details". */
  readOnly: boolean;
  onAction: (target: LinkTarget, action: TargetAction) => void;
}) {
  return (
    // Taller rows: names, contacts and reasons take two lines.
    <div style={cssVars({ "--o-row": "56px" })}>
      <DataGrid
        virtualize
        label="Link targets"
        columns={columns}
        rows={targets}
        getRowId={(target) => target.id}
        loading={loading ? 6 : false}
        selection={selection}
        actionsVisible
        actionsWidth="48px"
        rowActions={(target) =>
          readOnly ? (
            <button
              type="button"
              className="o-btn o-btn-quiet o-sm o-icon-btn"
              aria-label={`View details for ${target.name ?? target.site}`}
              title="View details"
              onClick={() => onAction(target, "details")}
            >
              <InfoIcon aria-hidden />
            </button>
          ) : (
            <TargetMenu
              target={target}
              onAction={(action) => onAction(target, action)}
            />
          )
        }
      />
    </div>
  );
}

function TargetMenu({
  target,
  onAction,
}: {
  target: LinkTarget;
  onAction: (action: TargetAction) => void;
}) {
  const { status } = target;
  const isLive = status === "live";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            className="o-btn o-btn-quiet o-sm o-icon-btn"
            aria-label={`Actions for ${target.name ?? target.site}`}
          />
        }
      >
        <DotsThreeIcon aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-auto min-w-44"
        // React bubbles the menu's keys to the grid, where Space selects the
        // row and Page Down leaves it.
        onKeyDown={(event) => event.stopPropagation()}
      >
        <DropdownMenuItem onClick={() => onAction("details")}>
          <InfoIcon />
          View details
        </DropdownMenuItem>
        {status === "declined" ? null : (
          <DropdownMenuItem onClick={() => onAction("declined")}>
            <ProhibitIcon />
            Mark declined
          </DropdownMenuItem>
        )}
        {status === "needs_person" ? null : (
          <DropdownMenuItem onClick={() => onAction("needs_person")}>
            <UserIcon />
            Needs a person
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onClick={() => onAction("live")}>
          <LinkIcon />
          {isLive ? "Edit live link…" : "Mark live…"}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => onAction("notes")}>
          <NotePencilIcon />
          Edit notes
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
