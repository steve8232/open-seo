import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireLinkBuilding } from "@/server/features/link-building/access";
import { LinkTargetService } from "@/server/features/link-building/services/LinkTargetService";
import { AppError } from "@/server/lib/errors";
import {
  requireProjectContext,
  requireProjectRead,
} from "@/serverFunctions/middleware";
import {
  LINK_TARGET_KINDS,
  LINK_TARGET_STATUSES,
} from "@/types/schemas/link-building";

// Link targets for the app. The `projectId` field in each validator is what
// triggers project authorization (ADR 0001); the service never authorizes.

const listSchema = z.object({
  projectId: z.string().min(1),
  kind: z.enum(LINK_TARGET_KINDS).optional(),
  status: z.enum(LINK_TARGET_STATUSES).optional(),
});

const approveSchema = z.object({
  projectId: z.string().min(1),
  targetIds: z.array(z.string().min(1)),
});

// Shape only; the service owns the rules and the refusal copy.
const updateSchema = z.object({
  projectId: z.string().min(1),
  targetId: z.string().min(1),
  notes: z.string().optional(),
  // Approval has its own function; "found" is never set by hand.
  status: z.enum(["declined", "needs_person", "live"]).optional(),
  liveUrl: z.string().optional(),
});

export const listLinkTargets = createServerFn({ method: "POST" })
  .middleware(requireProjectRead)
  .validator(listSchema)
  .handler(async ({ data, context }) => {
    await requireLinkBuilding();
    return LinkTargetService.listTargets(context.projectId, {
      kind: data.kind,
      status: data.status,
    });
  });

export const approveLinkTargets = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(approveSchema)
  .handler(async ({ data, context }) => {
    await requireLinkBuilding();
    return LinkTargetService.approveTargets(context.projectId, data.targetIds);
  });

export const updateLinkTarget = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(updateSchema)
  .handler(async ({ data, context }) => {
    await requireLinkBuilding();
    try {
      const target = await LinkTargetService.updateTarget(
        context.projectId,
        data.targetId,
        { notes: data.notes, status: data.status, liveUrl: data.liveUrl },
        "member",
      );
      return { ok: true as const, target };
    } catch (error) {
      // A refusal is the answer the form shows, and thrown errors reach the
      // client stripped to their code.
      if (error instanceof AppError && error.code === "VALIDATION_ERROR") {
        return { ok: false as const, message: error.message };
      }
      throw error;
    }
  });
