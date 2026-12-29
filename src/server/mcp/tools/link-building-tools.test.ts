import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LinkTarget } from "@/types/schemas/link-building";
import {
  listLinkTargetsTool,
  updateLinkTargetTool,
} from "./link-building-tools";
import { makeToolContext, textContent } from "./tool-test-support";

const mocks = vi.hoisted(() => ({
  listTargets: vi.fn(),
  getTargets: vi.fn(),
  updateTarget: vi.fn(),
  setStatus: vi.fn(),
  summarize: vi.fn(),
}));

vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("@/server/features/projects/services/ProjectService", () => ({
  ProjectService: { getAccessibleProject: async () => ({ id: "project_1" }) },
}));
vi.mock(
  "@/server/features/link-building/repositories/LinkTargetRepository",
  () => ({ LinkTargetRepository: mocks }),
);

const stored = (overrides: Partial<LinkTarget> = {}): LinkTarget => ({
  id: "target_1",
  projectId: "project_1",
  kind: "outreach",
  site: "example.com",
  pageUrl: null,
  name: null,
  reason: "Lists tools like ours.",
  contactName: null,
  contactEmail: null,
  contactSourceUrl: null,
  status: "found",
  notes: null,
  liveUrl: null,
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-01T10:00:00.000Z",
  approvedAt: null,
  liveAt: null,
  closedAt: null,
  ...overrides,
});

beforeEach(() => {
  mocks.listTargets.mockResolvedValue([stored()]);
  mocks.getTargets.mockResolvedValue([stored()]);
  mocks.summarize.mockResolvedValue({
    byStatus: { found: 1, approved: 0, needs_person: 0, live: 0, declined: 0 },
    inPeriod: { found: 1, approved: 0, live: 0 },
    liveLinks: [],
  });
});

const list = (args: { from?: string; to?: string } = {}) =>
  listLinkTargetsTool.handler(
    { projectId: "project_1", ...args },
    makeToolContext(),
  );

describe("list_link_targets", () => {
  it("returns a target's notes, on one line of the text", async () => {
    const notes = "Spoke to Sam.\nAsk again in May.";
    mocks.listTargets.mockResolvedValue([stored({ notes })]);

    const result = await list();

    expect(textContent(result)).toContain(
      String.raw`notes: "Spoke to Sam.\nAsk again in May."`,
    );
    expect(result.structuredContent.targets).toEqual([
      expect.objectContaining({ notes }),
    ]);
  });
});

describe("update_link_target", () => {
  const update = (args: { notes?: string; status?: "declined" }) =>
    updateLinkTargetTool.handler(
      { projectId: "project_1", targetId: "target_1", ...args },
      makeToolContext(),
    );

  it.each(["found", "needs_person"] as const)(
    "declines a target that is %s",
    async (status) => {
      mocks.getTargets.mockResolvedValue([stored({ status })]);

      await update({ status: "declined" });

      expect(mocks.setStatus).toHaveBeenCalledWith(
        "project_1",
        ["target_1"],
        "declined",
        "closedAt",
      );
    },
  );

  it.each(["approved", "live", "declined"] as const)(
    "leaves the status of a target that is %s to a member, but writes its notes",
    async (status) => {
      mocks.getTargets.mockResolvedValue([stored({ status })]);

      await expect(
        update({ status: "declined", notes: "x" }),
      ).rejects.toMatchObject({
        code: "VALIDATION_ERROR",
        message: expect.stringContaining("Link building page"),
      });
      expect(mocks.updateTarget).not.toHaveBeenCalled();
      expect(mocks.setStatus).not.toHaveBeenCalled();

      await update({ notes: "x" });
      expect(mocks.updateTarget).toHaveBeenCalledWith("project_1", "target_1", {
        notes: "x",
      });
    },
  );
});
