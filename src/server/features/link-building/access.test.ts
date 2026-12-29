import { beforeEach, describe, expect, it, vi } from "vitest";
import { requireLinkBuilding } from "@/server/features/link-building/access";
import {
  isEveryAppServerAuthMode,
  isHostedServerAuthMode,
} from "@/server/lib/runtime-env";

vi.mock("@/server/lib/runtime-env", () => ({
  isHostedServerAuthMode: vi.fn(),
  isEveryAppServerAuthMode: vi.fn(),
}));

beforeEach(() => {
  vi.mocked(isHostedServerAuthMode).mockResolvedValue(false);
  vi.mocked(isEveryAppServerAuthMode).mockResolvedValue(false);
});

describe("requireLinkBuilding", () => {
  it("allows a self-hosted install", async () => {
    await expect(requireLinkBuilding()).resolves.toBeUndefined();
  });

  it.each([
    ["a hosted", isHostedServerAuthMode],
    ["an Every App", isEveryAppServerAuthMode],
  ])("is not found on %s install", async (_, isMode) => {
    vi.mocked(isMode).mockResolvedValue(true);

    await expect(requireLinkBuilding()).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });
});
