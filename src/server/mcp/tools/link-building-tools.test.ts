import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LinkTarget } from "@/types/schemas/link-building";
import { listLinkTargetsTool } from "./link-building-tools";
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
