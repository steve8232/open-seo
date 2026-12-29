import { useId, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Btn, GlassDialog } from "@/client/components/optic";
import { Field, FieldError, FieldLabel } from "@/client/components/ui/field";
import { Input } from "@/client/components/ui/input";
import { Textarea } from "@/client/components/ui/textarea";
import { updateLinkTarget } from "@/serverFunctions/linkBuilding";
import type { LinkTarget } from "@/types/schemas/link-building";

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

/** The full notes: a form for members, plain text for viewers. */
export function NotesDialog({
  target,
  readOnly,
  onClose,
}: {
  target: LinkTarget;
  readOnly: boolean;
  onClose: () => void;
}) {
  const inputId = useId();
  const [notes, setNotes] = useState(target.notes ?? "");
  const update = useUpdateTarget(target.projectId);

  if (readOnly) {
    return (
      <GlassDialog
        title="Notes"
        description={target.name ?? target.site}
        onClose={onClose}
        actions={<Btn onClick={onClose}>Close</Btn>}
      >
        <div
          // Focusable, so the keyboard can scroll a long note.
          tabIndex={0}
          role="region"
          aria-label="Notes"
          className="max-h-[50vh] overflow-y-auto rounded-sm wrap-anywhere whitespace-pre-wrap outline-offset-4 focus-visible:outline-2 focus-visible:outline-(--o-focus)"
        >
          {target.notes}
        </div>
      </GlassDialog>
    );
  }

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
