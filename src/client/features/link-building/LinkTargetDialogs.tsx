import { useId, useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Btn, GlassDialog } from "@/client/components/optic";
import { SafeExternalLink } from "@/client/components/SafeExternalLink";
import { Field, FieldError, FieldLabel } from "@/client/components/ui/field";
import { Input } from "@/client/components/ui/input";
import { Textarea } from "@/client/components/ui/textarea";
import { updateLinkTarget } from "@/serverFunctions/linkBuilding";
import type { LinkTarget } from "@/types/schemas/link-building";
import { STATUS_LABELS } from "./TargetsGrid";

export function linkTargetsQueryKey(projectId: string) {
  return ["linkTargets", projectId];
}

/** Saves a change to one target. A refusal comes back as `ok: false`. */
export function useUpdateTarget(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (
      patch: Omit<Parameters<typeof updateLinkTarget>[0]["data"], "projectId">,
    ) => updateLinkTarget({ data: { projectId, ...patch } }),
    // A refused change means the list on screen may be out of date too.
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: linkTargetsQueryKey(projectId),
      }),
  });
}

/** Marks a target live, or corrects the link of one that already is. */
export function LiveLinkDialog({
  target,
  onClose,
}: {
  target: LinkTarget;
  onClose: () => void;
}) {
  const inputId = useId();
  const [liveUrl, setLiveUrl] = useState(target.liveUrl ?? "");
  const update = useUpdateTarget(target.projectId);
  const isLive = target.status === "live";
  const refusal = update.data?.ok === false ? update.data.message : null;

  return (
    <GlassDialog
      title={isLive ? "Edit live link" : "Mark live"}
      description={`The page on ${target.site} that links to your site.`}
      busy={update.isPending}
      onClose={onClose}
    >
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          update.mutate(
            {
              targetId: target.id,
              liveUrl: liveUrl.trim(),
              // On a live target, only the link changes.
              status: isLive ? undefined : "live",
            },
            {
              onSuccess: (result) => {
                if (!result.ok) return;
                toast.success(isLive ? "Live link saved" : "Marked live");
                onClose();
              },
            },
          );
        }}
      >
        <Field>
          <FieldLabel htmlFor={inputId}>Linking page</FieldLabel>
          <Input
            id={inputId}
            type="url"
            autoFocus
            autoComplete="off"
            placeholder={`https://${target.site}/…`}
            value={liveUrl}
            aria-invalid={refusal ? true : undefined}
            aria-describedby={refusal ? `${inputId}-error` : undefined}
            onChange={(event) => setLiveUrl(event.target.value)}
          />
          {refusal ? (
            <FieldError id={`${inputId}-error`}>{refusal}</FieldError>
          ) : null}
        </Field>
        <div className="o-dialog-actions">
          <Btn variant="quiet" disabled={update.isPending} onClick={onClose}>
            Cancel
          </Btn>
          <Btn
            type="submit"
            variant="primary"
            pending={update.isPending}
            // A target that was live before keeps its link, ready to reuse.
            disabled={
              !liveUrl.trim() || (isLive && liveUrl.trim() === target.liveUrl)
            }
          >
            {isLive ? "Save link" : "Mark live"}
          </Btn>
        </div>
      </form>
    </GlassDialog>
  );
}

export function NotesDialog({
  target,
  onClose,
}: {
  target: LinkTarget;
  onClose: () => void;
}) {
  const inputId = useId();
  const [notes, setNotes] = useState(target.notes ?? "");
  const update = useUpdateTarget(target.projectId);

  return (
    <GlassDialog
      title="Edit notes"
      description={target.name ?? target.site}
      busy={update.isPending}
      onClose={onClose}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          update.mutate(
            { targetId: target.id, notes: notes.trim() },
            {
              onSuccess: (result) => {
                if (!result.ok) {
                  toast.error(result.message);
                  return;
                }
                toast.success("Notes saved");
                onClose();
              },
            },
          );
        }}
      >
        <Field>
          <FieldLabel htmlFor={inputId}>Notes</FieldLabel>
          <Textarea
            id={inputId}
            autoFocus
            className="min-h-28"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
          />
        </Field>
        <div className="o-dialog-actions">
          <Btn variant="quiet" disabled={update.isPending} onClick={onClose}>
            Cancel
          </Btn>
          <Btn
            type="submit"
            variant="primary"
            pending={update.isPending}
            disabled={notes.trim() === (target.notes ?? "")}
          >
            Save notes
          </Btn>
        </div>
      </form>
    </GlassDialog>
  );
}

/** `half` puts two short values on one line. */
function Detail({
  label,
  half = false,
  children,
}: {
  label: string;
  half?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={half ? undefined : "col-span-2"}>
      <dt className="text-(--o-ink-3)">{label}</dt>
      <dd className="mt-0.5">{children}</dd>
    </div>
  );
}

/** An address in full, wrapping where the grid would cut it off. */
function DetailLink({ url, label = url }: { url: string; label?: string }) {
  return (
    <SafeExternalLink
      url={url}
      label={label}
      className="underline underline-offset-3 [&>svg]:ml-1 [&>svg]:inline"
    />
  );
}

/** Everything known about a target. Phones hide most of the grid's columns. */
export function DetailsDialog({
  target,
  onClose,
}: {
  target: LinkTarget;
  onClose: () => void;
}) {
  const { contactName, contactEmail, contactSourceUrl } = target;
  return (
    <GlassDialog
      title={target.name ?? target.site}
      onClose={onClose}
      actions={<Btn onClick={onClose}>Close</Btn>}
    >
      <div
        // Focusable, so the keyboard can scroll long details.
        tabIndex={0}
        role="region"
        aria-label="Target details"
        className="max-h-[65vh] overflow-y-auto rounded-sm wrap-anywhere outline-offset-4 focus-visible:outline-2 focus-visible:outline-(--o-focus)"
      >
        <dl className="grid grid-cols-2 gap-4">
          <Detail label="Site">{target.site}</Detail>
          <Detail label="Kind" half>
            {target.kind === "directory" ? "Directory" : "Outreach"}
          </Detail>
          <Detail label="Status" half>
            {STATUS_LABELS[target.status]}
          </Detail>
          {target.pageUrl ? (
            <Detail label="Page">
              <DetailLink url={target.pageUrl} />
            </Detail>
          ) : null}
          <Detail label="Why">{target.reason}</Detail>
          <Detail label="Contact">
            {contactSourceUrl ? (
              <>
                {contactName ? <div>{contactName}</div> : null}
                {contactEmail ? <div>{contactEmail}</div> : null}
                <DetailLink url={contactSourceUrl} label="Source" />
              </>
            ) : (
              "None found"
            )}
          </Detail>
          {target.liveUrl ? (
            <Detail label="Live link">
              <DetailLink url={target.liveUrl} />
            </Detail>
          ) : null}
          {target.liveAt ? (
            <Detail label="Marked live">
              <time dateTime={target.liveAt}>
                {new Date(target.liveAt).toLocaleDateString()}
              </time>
            </Detail>
          ) : null}
          {target.notes ? (
            <Detail label="Notes">
              <span className="whitespace-pre-wrap">{target.notes}</span>
            </Detail>
          ) : null}
        </dl>
      </div>
    </GlassDialog>
  );
}
