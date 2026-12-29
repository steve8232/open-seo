import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { expect, it, vi } from "vitest";
import { createAgentTools } from "@/server/features/agent/tools";
import { createWorkersOAuthMcpProps } from "./context";
import { createOpenSeoMcpServer } from "./server";

const { env } = vi.hoisted(() => ({ env: { AUTH_MODE: "hosted" } }));
vi.mock("cloudflare:workers", () => ({
  env,
  waitUntil: vi.fn(),
  DurableObject: class {
    readonly ctx = null;
  },
}));

const LINK_TOOLS = [
  "save_link_targets",
  "list_link_targets",
  "update_link_target",
];

async function mcpToolNames() {
  const server = await createOpenSeoMcpServer(
    createWorkersOAuthMcpProps({
      userId: "user_test",
      userEmail: "test@example.com",
      organizationId: "org_test",
      baseUrl: "https://open-seo.test",
    }),
  );
  const client = new Client({ name: "link-building", version: "1" });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  const { tools } = await client.listTools();
  await client.close();
  return tools.map((tool) => tool.name);
}

async function agentToolNames() {
  const { tools } = await createAgentTools("project_1", []);
  return Object.keys(tools);
}

// The Every App catalog is counted in everyapp/tools.test.ts.
it.each([
  ["MCP", mcpToolNames],
  ["the in-app agent", agentToolNames],
])("%s lists link target tools only where they work", async (_, toolNames) => {
  env.AUTH_MODE = "hosted";
  const hosted = await toolNames();
  env.AUTH_MODE = "local_noauth";
  const selfHosted = await toolNames();

  expect(selfHosted.filter((name) => !hosted.includes(name))).toEqual(
    LINK_TOOLS,
  );
});
