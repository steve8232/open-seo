import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  ArrowClockwiseIcon,
  CheckIcon,
  HandshakeIcon,
  MagnifyingGlassMinusIcon,
  WarningIcon,
} from "@phosphor-icons/react";
import { toast } from "sonner";
import {
  Btn,
  fmtInt,
  PageFrame,
  PageHead,
  Panel,
  PanelHead,
  SectionMessage,
  Seg,
  SelectionDock,
} from "@/client/components/optic";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/client/components/ui/select";
import { useAgentAccess } from "@/client/features/agent/useAgentAccess";
import { useReadOnly } from "@/client/features/team/readOnly";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import {
  approveLinkTargets,
  listLinkTargets,
} from "@/serverFunctions/linkBuilding";
import {
  LINK_TARGET_STATUSES,
  type LinkTarget,
  type LinkTargetStatus,
} from "@/types/schemas/link-building";
import {
  DetailsDialog,
  linkTargetsQueryKey,
  LiveLinkDialog,
  NotesDialog,
  useUpdateTarget,
} from "./LinkTargetDialogs";
import { STATUS_LABELS, TargetsGrid, type TargetAction } from "./TargetsGrid";

export const LINK_BUILDING_TABS = [
  "all",
  "outreach",
  "directories",
  "needs-person",
] as const;
type Tab = (typeof LINK_BUILDING_TABS)[number];
type View = { tab: Tab; status?: LinkTargetStatus };

const TAB_OPTIONS: { value: Tab; label: string }[] = [
  { value: "all", label: "All" },
  { value: "outreach", label: "Outreach" },
  { value: "directories", label: "Directories" },
  { value: "needs-person", label: "Needs a person" },
];

function inTab(target: LinkTarget, tab: Tab) {
  if (tab === "outreach") return target.kind === "outreach";
  if (tab === "directories") return target.kind === "directory";
  if (tab === "needs-person") return target.status === "needs_person";
  return true;
}

/** The service approves only these; the rest of a selection is left alone. */
function canApprove({ status }: LinkTarget) {
  return status === "found" || status === "needs_person";
}

export function LinkBuildingPage({
  projectId,
  tab,
  status: statusParam,
  onView,
}: {
  projectId: string;
  tab: Tab;
  status: LinkTargetStatus | undefined;
  onView: (view: View) => void;
}) {
  const readOnly = useReadOnly();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [dialog, setDialog] = useState<{
    kind: "live" | "notes" | "details";
    target: LinkTarget;
  } | null>(null);

  // The whole list: the tabs and the filter narrow it without another request.
  const targetsQuery = useQuery({
    queryKey: linkTargetsQueryKey(projectId),
    queryFn: () => listLinkTargets({ data: { projectId } }),
    // The agent adds targets while this page is closed.
    staleTime: 0,
  });
  const targets = targetsQuery.data;

  // "Needs a person" is itself a status, so it has no filter of its own.
  const status = tab === "needs-person" ? undefined : statusParam;
  const inThisTab = useMemo(
    () => (targets ?? []).filter((target) => inTab(target, tab)),
    [targets, tab],
  );
  const rows = useMemo(
    () =>
      status
        ? inThisTab.filter((target) => target.status === status)
        : inThisTab,
    [inThisTab, status],
  );
  const selectedRows = rows.filter((target) => selected.has(target.id));
  const approvable = selectedRows.filter(canApprove);

  const approveLabel =
    approvable.length > 0 && approvable.length < selectedRows.length
      ? `Approve ${fmtInt(approvable.length)}`
      : "Approve";

  const clearSelection = () => setSelected(new Set());
  const show = (view: View) => {
    clearSelection();
    onView(view);
  };

  const approve = useMutation({
    mutationFn: (targetIds: string[]) =>
      approveLinkTargets({ data: { projectId, targetIds } }),
    onSuccess: async ({ approved }) => {
      // Someone else changed the selection since this list loaded.
      if (approved === 0)
        toast.info("Nothing was approved. These targets had already changed.");
      else
        toast.success(
          `${fmtInt(approved)} ${approved === 1 ? "target" : "targets"} approved`,
        );
      clearSelection();
      await queryClient.invalidateQueries({
        queryKey: linkTargetsQueryKey(projectId),
      });
    },
  });
  const update = useUpdateTarget(projectId);

  const act = (target: LinkTarget, action: TargetAction) => {
    if (action === "live" || action === "notes" || action === "details") {
      setDialog({ kind: action, target });
      return;
    }
    update.mutate(
      { targetId: target.id, status: action },
      {
        onSuccess: (result) => {
          if (result.ok)
            toast.success(
              action === "declined"
                ? "Marked declined"
                : "Moved to Needs a person",
            );
          else toast.error(result.message);
        },
      },
    );
  };

  const retry = (
    <Btn
      size="sm"
      icon={<ArrowClockwiseIcon aria-hidden />}
      pending={targetsQuery.isFetching}
      onClick={() => void targetsQuery.refetch()}
    >
      Try again
    </Btn>
  );

  let body;
  if (!targets && targetsQuery.isError) {
    body = (
      <Panel>
        <SectionMessage
          icon={WarningIcon}
          tone="bad"
          title="Couldn't load your link targets"
          actions={retry}
        >
          {getStandardErrorMessage(targetsQuery.error, "Something went wrong.")}
        </SectionMessage>
      </Panel>
    );
  } else if (targets?.length === 0) {
    body = <NoTargets projectId={projectId} />;
  } else {
    body = (
      <Panel className="o-results" labelledBy="link-targets-title">
        <PanelHead
          id="link-targets-title"
          title="Targets"
          count={
            !targets
              ? undefined
              : status
                ? `${fmtInt(rows.length)} of ${fmtInt(inThisTab.length)}`
                : fmtInt(rows.length)
          }
          actions={
            tab === "needs-person" ? null : (
              <StatusFilter
                value={status}
                onChange={(next) => show({ tab, status: next })}
              />
            )
          }
        />
        {targetsQuery.isError ? (
          <div className="o-error-strip" role="alert">
            <WarningIcon aria-hidden />
            <span>
              Couldn't refresh the list.{" "}
              {getStandardErrorMessage(
                targetsQuery.error,
                "Something went wrong.",
              )}
            </span>
            {retry}
          </div>
        ) : null}
        {targets && rows.length === 0 ? (
          <NoMatches
            tab={tab}
            status={status}
            onClear={() => show({ tab: status ? tab : "all" })}
          />
        ) : (
          <TargetsGrid
            targets={rows}
            loading={!targets}
            selection={
              readOnly ? undefined : { selected, onChange: setSelected }
            }
            readOnly={readOnly}
            onAction={act}
          />
        )}
      </Panel>
    );
  }

  return (
    <>
      <PageFrame
        head={
          <PageHead
            title="Link building"
            description="Sites that could link to yours, and where each one stands."
          />
        }
        band={
          <Seg
            label="Link targets to show"
            options={TAB_OPTIONS}
            value={tab}
            onChange={(next) => show({ tab: next, status: statusParam })}
          />
        }
        dock={
          readOnly ? null : (
            <SelectionDock
              count={selectedRows.length}
              total={rows.length}
              onSelectAll={() =>
                setSelected(new Set(rows.map((target) => target.id)))
              }
              onClear={clearSelection}
            >
              <Btn
                variant="quiet"
                icon={<CheckIcon aria-hidden />}
                pending={approve.isPending}
                disabled={approvable.length === 0}
                title={
                  approvable.length < selectedRows.length
                    ? "Only targets marked Found or Needs a person can be approved"
                    : undefined
                }
                // The dock hides its labels on phones.
                aria-label={approveLabel}
                onClick={() =>
                  approve.mutate(approvable.map((target) => target.id))
                }
              >
                <span className="o-t">{approveLabel}</span>
              </Btn>
            </SelectionDock>
          )
        }
      >
        {body}
      </PageFrame>
      {dialog?.kind === "live" ? (
        <LiveLinkDialog
          target={dialog.target}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog?.kind === "notes" ? (
        <NotesDialog target={dialog.target} onClose={() => setDialog(null)} />
      ) : null}
      {dialog?.kind === "details" ? (
        <DetailsDialog target={dialog.target} onClose={() => setDialog(null)} />
      ) : null}
    </>
  );
}

const STATUS_OPTIONS = [
  { value: "any", label: "Any status" },
  ...LINK_TARGET_STATUSES.map((value) => ({
    value,
    label: STATUS_LABELS[value],
  })),
];

function StatusFilter({
  value,
  onChange,
}: {
  value: LinkTargetStatus | undefined;
  onChange: (status: LinkTargetStatus | undefined) => void;
}) {
  return (
    <Select
      items={STATUS_OPTIONS}
      value={value ?? "any"}
      onValueChange={(next) =>
        onChange(LINK_TARGET_STATUSES.find((option) => option === next))
      }
    >
      <SelectTrigger size="sm" aria-label="Status">
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="end">
        {STATUS_OPTIONS.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function NoTargets({ projectId }: { projectId: string }) {
  const readOnly = useReadOnly();
  const access = useAgentAccess(readOnly ? undefined : projectId);
  return (
    <Panel>
      <SectionMessage
        icon={HandshakeIcon}
        size="page"
        title="No link targets yet"
        actions={
          !readOnly && access.data ? (
            <Link
              className="o-btn o-btn-primary"
              to="/agent"
              search={{ project: projectId }}
            >
              Open the agent
            </Link>
          ) : null
        }
      >
        Ask the agent to find link prospects for this project. What it finds
        appears here for you to approve.
      </SectionMessage>
    </Panel>
  );
}

const EMPTY_TAB_TITLES: Record<Tab, string> = {
  all: "No targets",
  outreach: "No outreach targets",
  directories: "No directory targets",
  "needs-person": "Nothing needs a person",
};

function NoMatches({
  tab,
  status,
  onClear,
}: {
  tab: Tab;
  status: LinkTargetStatus | undefined;
  onClear: () => void;
}) {
  return (
    <SectionMessage
      icon={MagnifyingGlassMinusIcon}
      title={
        status
          ? `${EMPTY_TAB_TITLES[tab]} with the status “${STATUS_LABELS[status]}”`
          : EMPTY_TAB_TITLES[tab]
      }
      divider
      actions={
        <Btn size="sm" onClick={onClear}>
          {status ? "Clear filter" : "Show all targets"}
        </Btn>
      }
    />
  );
}
