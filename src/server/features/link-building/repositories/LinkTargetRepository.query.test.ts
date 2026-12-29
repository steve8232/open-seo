import { readFileSync } from "node:fs";
import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  it,
  vi,
} from "vitest";
import type { LinkTarget } from "@/types/schemas/link-building";
import type * as LinkTargetRepositoryModule from "./LinkTargetRepository";

// Real in-memory SQLite: what a report counts is decided in the generated SQL.

vi.mock("cloudflare:workers", () => ({ env: { DATABASE_PROVIDER: "d1" } }));

let client: Client;
let LinkTargetRepository: typeof LinkTargetRepositoryModule.LinkTargetRepository;

beforeAll(async () => {
  client = createClient({ url: "file::memory:" });
  const testDb = drizzle(client);
  // Load the real repository after installing the runtime database.
  vi.doMock("@/db", () => ({ db: testDb }));
  await client.executeMultiple(
    [
      `CREATE TABLE projects (id text PRIMARY KEY);`,
      `INSERT INTO projects (id) VALUES ('project_1'), ('project_2');`,
      readFileSync("drizzle/sqlite/0096_daffy_jubilee.sql", "utf8"),
    ].join("\n"),
  );
  ({ LinkTargetRepository } = await import("./LinkTargetRepository"));
});

afterAll(() => {
  client.close();
});

beforeEach(async () => {
  vi.useFakeTimers();
  await client.execute("DELETE FROM link_targets");
});

afterEach(() => {
  vi.useRealTimers();
});

const FROM = "2026-12-01T00:00:00.000Z";
const TO = "2026-12-31T23:59:59.999Z";

/** Inserts a target found at `foundAt`; its site is its id. */
async function insert(
  id: string,
  foundAt: string,
  overrides: Partial<LinkTarget> = {},
) {
  vi.setSystemTime(foundAt);
  await LinkTargetRepository.insertTargets([
    {
      id,
      projectId: "project_1",
      kind: "outreach",
      site: id,
      pageUrl: null,
      name: null,
      reason: "Lists tools like ours.",
      contactName: null,
      contactEmail: null,
      contactSourceUrl: null,
      status: "found",
      notes: null,
      liveUrl: null,
      approvedAt: null,
      liveAt: null,
      closedAt: null,
      ...overrides,
    },
  ]);
}

const summarize = () =>
  LinkTargetRepository.summarize("project_1", { from: FROM, to: TO });

it("counts each step by its own date, with both ends of the period included", async () => {
  await insert("before.com", "2026-11-30T23:59:59.999Z", { approvedAt: FROM });
  await insert("first.com", FROM);
  await insert("last.com", TO, {
    status: "live",
    liveUrl: "https://last.com/links",
    approvedAt: "2027-01-01T00:00:00.000Z",
    liveAt: TO,
  });
  await insert("after.com", "2027-01-01T00:00:00.000Z");
  await insert("other-project.com", FROM, { projectId: "project_2" });

  const { inPeriod } = await summarize();

  expect(inPeriod).toEqual({ found: 2, approved: 1, live: 1 });
});

it("drops a declined link from the live count and the live links together", async () => {
  const live = { status: "live", liveAt: FROM } as const;
  await insert("kept.com", FROM, { ...live, liveUrl: "https://kept.com/a" });
  await insert("undone.com", FROM, {
    ...live,
    liveUrl: "https://undone.com/a",
  });

  await LinkTargetRepository.setStatus(
    "project_1",
    ["undone.com"],
    "declined",
    "closedAt",
  );
  const { inPeriod, liveLinks } = await summarize();

  expect(inPeriod.live).toBe(1);
  expect(liveLinks.map((link) => link.site)).toEqual(["kept.com"]);
});

it("keeps the first approval date when a target is approved again", async () => {
  await insert("a.com", FROM);
  const setStatus = (at: string, status: "approved" | "needs_person") => {
    vi.setSystemTime(at);
    return LinkTargetRepository.setStatus(
      "project_1",
      ["a.com"],
      status,
      status === "approved" ? "approvedAt" : null,
    );
  };

  await setStatus("2026-12-02T10:00:00.000Z", "approved");
  await setStatus("2026-12-03T10:00:00.000Z", "needs_person");
  await setStatus("2026-12-04T10:00:00.000Z", "approved");

  const [target] = await LinkTargetRepository.getTargets("project_1", [
    "a.com",
  ]);
  expect(target).toMatchObject({
    status: "approved",
    approvedAt: "2026-12-02T10:00:00.000Z",
    updatedAt: "2026-12-04T10:00:00.000Z",
  });
});

it("dates a live link from when the target last entered live", async () => {
  await insert("a.com", FROM, { liveUrl: "https://a.com/links" });
  const setStatus = async (at: string, status: "live" | "declined") => {
    vi.setSystemTime(at);
    await LinkTargetRepository.setStatus(
      "project_1",
      ["a.com"],
      status,
      status === "live" ? "liveAt" : "closedAt",
    );
    const [target] = await LinkTargetRepository.getTargets("project_1", [
      "a.com",
    ]);
    return target;
  };
  const mistake = "2026-11-10T10:00:00.000Z";
  const entered = "2026-12-05T10:00:00.000Z";

  await setStatus(mistake, "live");
  expect(await setStatus("2026-11-11T10:00:00.000Z", "declined")).toMatchObject(
    { liveAt: mistake, liveUrl: "https://a.com/links" },
  );
  expect((await setStatus(entered, "live")).liveAt).toBe(entered);
  // Already live: saving it again does not move the date.
  expect((await setStatus("2026-12-09T10:00:00.000Z", "live")).liveAt).toBe(
    entered,
  );
});
