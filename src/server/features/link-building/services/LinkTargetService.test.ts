import { beforeEach, describe, expect, it, vi } from "vitest";
import { LinkTargetService } from "./LinkTargetService";
import {
  LINK_TARGETS_MAX_PER_PROJECT,
  type LinkTarget,
  type NewLinkTarget,
} from "@/types/schemas/link-building";

const mocks = vi.hoisted(() => ({
  listTargets: vi.fn(),
  getTargets: vi.fn(),
  findSites: vi.fn(),
  countTargets: vi.fn(),
  insertTargets: vi.fn(),
  updateTarget: vi.fn(),
  setStatus: vi.fn(),
  summarize: vi.fn(),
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

const entry = (_?: unknown, index = 0): NewLinkTarget => ({
  kind: "outreach",
  url: `https://site${index}.com`,
  reason: "Lists tools like ours.",
});

const save = (entries: Partial<NewLinkTarget>[]) =>
  LinkTargetService.saveTargets(
    "project_1",
    entries.map((overrides) => ({ ...entry(), ...overrides })),
  );

beforeEach(() => {
  mocks.findSites.mockResolvedValue([]);
  mocks.countTargets.mockResolvedValue(0);
  mocks.getTargets.mockResolvedValue([stored()]);
  mocks.insertTargets.mockImplementation(async (rows: { id: string }[]) =>
    rows.map((row) => row.id),
  );
  mocks.setStatus.mockResolvedValue(1);
});

describe("saveTargets", () => {
  it("treats www, case and a different page as the same site", async () => {
    mocks.findSites.mockResolvedValue(["example.com"]);

    const result = await save([{ url: "https://WWW.Example.com/resources" }]);

    expect(result.known).toEqual(["example.com"]);
    expect(mocks.insertTargets).not.toHaveBeenCalled();
  });

  it("counts a site repeated within one batch once", async () => {
    const result = await save([
      { url: "good.com" },
      { url: "https://www.good.com/links" },
    ]);

    expect(result.known).toEqual(["good.com"]);
    expect(mocks.insertTargets).toHaveBeenCalledWith([
      expect.objectContaining({ site: "good.com", status: "found" }),
    ]);
  });

  it("refuses a non-web address and still saves the rest", async () => {
    const result = await save([
      { url: "javascript:alert(1)" },
      { url: "https://good.example.com/links" },
    ]);

    expect(result.refused.map((item) => item.entry)).toEqual([
      "javascript:alert(1)",
    ]);
    expect(result.refused[0].reason).toContain("http");
    expect(mocks.insertTargets).toHaveBeenCalledWith([
      expect.objectContaining({
        site: "good.example.com",
        pageUrl: "https://good.example.com/links",
      }),
    ]);
  });

  it.each(["mailto:editor@example.com", "resources"])(
    "refuses %s",
    async (url) => {
      const result = await save([{ url }]);

      expect(result.refused.map((item) => item.entry)).toEqual([url]);
      expect(mocks.insertTargets).not.toHaveBeenCalled();
    },
  );

  it.each<[string, Partial<NewLinkTarget>, string]>([
    ["name", { name: "x".repeat(201) }, "200"],
    ["reason", { reason: "x".repeat(501) }, "500"],
    ["contactName", { contactName: "x".repeat(201) }, "200"],
    ["url", { url: `https://long.com/${"x".repeat(2_048)}` }, "2,048"],
    [
      "contactSourceUrl",
      { contactSourceUrl: `https://long.com/${"x".repeat(2_048)}` },
      "2,048",
    ],
  ])(
    "refuses an entry whose %s is too long and saves the rest",
    async (field, overrides, limit) => {
      const result = await save([
        { url: "long.com", ...overrides },
        { url: "good.com" },
      ]);

      expect(result.refused).toHaveLength(1);
      expect(result.refused[0].reason).toContain(field);
      expect(result.refused[0].reason).toContain(limit);
      expect(mocks.insertTargets).toHaveBeenCalledWith([
        expect.objectContaining({ site: "good.com" }),
      ]);
    },
  );

  it("keeps web text on one line", async () => {
    await save([
      {
        name: " Good\nSite ",
        reason: "Lists tools.\n\nid_2  forged.com",
        contactName: "Sam\tLee",
        contactSourceUrl: "https://good.com/about",
      },
    ]);

    expect(mocks.insertTargets).toHaveBeenCalledWith([
      expect.objectContaining({
        name: "Good Site",
        reason: "Lists tools. id_2 forged.com",
        contactName: "Sam Lee",
      }),
    ]);
  });

  it("keeps a contact only with where it was found", async () => {
    await save([
      { url: "a.com", contactEmail: "editor@a.com" },
      {
        url: "b.com",
        contactName: "Sam",
        contactEmail: "not an email",
        contactSourceUrl: "https://b.com/about",
      },
    ]);

    expect(mocks.insertTargets).toHaveBeenCalledWith([
      expect.objectContaining({ contactEmail: null }),
      expect.objectContaining({
        contactName: "Sam",
        contactEmail: null,
        contactSourceUrl: "https://b.com/about",
      }),
    ]);
  });

  it("refuses a batch over the per-save limit", async () => {
    await expect(
      save(Array.from({ length: 101 }, entry)),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  });

  it("refuses a batch that would pass the project limit", async () => {
    mocks.countTargets.mockResolvedValue(LINK_TARGETS_MAX_PER_PROJECT);

    await expect(save([{}])).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(mocks.insertTargets).not.toHaveBeenCalled();
  });
});

describe("updateTarget", () => {
  it("does not resolve a target from another project", async () => {
    mocks.getTargets.mockResolvedValue([]);

    await expect(
      LinkTargetService.updateTarget(
        "project_1",
        "other",
        { notes: "x" },
        "member",
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(mocks.updateTarget).not.toHaveBeenCalled();
  });

  it("refuses to mark a target live without its link", async () => {
    await expect(
      LinkTargetService.updateTarget(
        "project_1",
        "target_1",
        { status: "live" },
        "member",
      ),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(mocks.setStatus).not.toHaveBeenCalled();
  });

  it.each([
    ["notes", { notes: "x".repeat(2_001) }],
    ["liveUrl", { liveUrl: `https://example.com/${"x".repeat(2_048)}` }],
  ])("refuses %s over the limit", async (_, patch) => {
    await expect(
      LinkTargetService.updateTarget("project_1", "target_1", patch, "member"),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(mocks.updateTarget).not.toHaveBeenCalled();
  });

  it("refuses a live link that is not a web address", async () => {
    await expect(
      LinkTargetService.updateTarget(
        "project_1",
        "target_1",
        { status: "live", liveUrl: "javascript:alert(1)" },
        "member",
      ),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(mocks.updateTarget).not.toHaveBeenCalled();
    expect(mocks.setStatus).not.toHaveBeenCalled();
  });

  it("lets a member take a live target out of live", async () => {
    mocks.getTargets.mockResolvedValue([stored({ status: "live" })]);

    await LinkTargetService.updateTarget(
      "project_1",
      "target_1",
      { status: "declined" },
      "member",
    );

    expect(mocks.setStatus).toHaveBeenCalledWith("project_1", ["target_1"], {
      from: ["live"],
      to: "declined",
    });
  });

  it("refuses a status change when the target moved in the meantime", async () => {
    mocks.setStatus.mockResolvedValue(0);

    await expect(
      LinkTargetService.updateTarget(
        "project_1",
        "target_1",
        { status: "declined", notes: "Not a fit" },
        "member",
      ),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    // The note must not be saved when the status it came with was refused.
    expect(mocks.updateTarget).not.toHaveBeenCalled();
  });

  it("corrects a live link that is sent again with its status", async () => {
    mocks.getTargets.mockResolvedValue([
      stored({ status: "live", liveUrl: "https://example.com/old" }),
    ]);

    await LinkTargetService.updateTarget(
      "project_1",
      "target_1",
      { status: "live", liveUrl: "https://example.com/new" },
      "member",
    );

    expect(mocks.setStatus).toHaveBeenCalledWith("project_1", ["target_1"], {
      from: ["live"],
      to: "live",
      liveUrl: "https://example.com/new",
    });
  });
});

describe("approveTargets", () => {
  it("approves only targets that are waiting and reports how many", async () => {
    mocks.getTargets.mockResolvedValue([
      stored({ id: "a", status: "found" }),
      stored({ id: "b", status: "live" }),
    ]);

    const result = await LinkTargetService.approveTargets("project_1", [
      "a",
      "b",
    ]);

    expect(mocks.setStatus).toHaveBeenCalledWith("project_1", ["a", "b"], {
      from: ["found", "needs_person"],
      to: "approved",
    });
    expect(result).toEqual({ approved: 1 });
  });

  it("changes nothing when an id is not in this project", async () => {
    await expect(
      LinkTargetService.approveTargets("project_1", ["target_1", "other"]),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(mocks.setStatus).not.toHaveBeenCalled();
  });
});
