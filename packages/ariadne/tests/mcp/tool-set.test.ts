import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { HUMAN_ONLY_OPERATIONS, MCP_TOOL_NAMES } from "../../src/services/mcp/tool-names";
import { ariJson } from "../helpers/cli";
import { createRepo, type TestRepo } from "../helpers/git-repo";
import { byId, MODERN_META, mcpSession, modernCall, type RpcMessage } from "./helpers";

type ListedTool = {
  name: string;
  annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean };
  inputSchema: { properties: Record<string, unknown> };
};
type CommandNode = { path: string; commands?: CommandNode[] };

const PINNED_TOOLS = [
  "ari_block",
  "ari_check",
  "ari_context",
  "ari_done",
  "ari_knowledge_search",
  "ari_list",
  "ari_new",
  "ari_next",
  "ari_note",
  "ari_ready",
  "ari_show",
  "ari_snapshot",
  "ari_snapshot_list",
  "ari_snapshot_show",
  "ari_start",
];
const READ_ONLY_SNAPSHOT_TOOLS = ["ari_snapshot_list", "ari_snapshot_show"];
const NAME_SEPARATOR = "_";

let repo: TestRepo;

beforeEach(async () => {
  repo = await createRepo();
  repo.write("README.md", "# fixture\n");
  await repo.commitAll("base");
});

afterEach(() => {
  repo.dispose();
});

async function listedTools(): Promise<ListedTool[]> {
  const session = await mcpSession(repo, [
    { id: 0, jsonrpc: "2.0", method: "tools/list", params: { _meta: MODERN_META } },
  ]);
  return toolsOf(session.messages);
}

function toolsOf(messages: readonly RpcMessage[]): ListedTool[] {
  const result = byId(messages, 0)?.result as { tools?: ListedTool[] } | undefined;
  return result?.tools ?? [];
}

function commandPaths(nodes: readonly CommandNode[]): string[] {
  return nodes.flatMap((node) => [node.path, ...commandPaths(node.commands ?? [])]);
}

function nameWords(name: string): string[] {
  return name.split(NAME_SEPARATOR).slice(1);
}

describe("the tool set", () => {
  test("is the one list in tool-names, which is the pinned set", async () => {
    const tools = await listedTools();

    expect([...MCP_TOOL_NAMES].sort()).toEqual(PINNED_TOOLS);
    expect(tools.map((tool) => tool.name).sort()).toEqual(PINNED_TOOLS);
  });

  test("tells a client which tools only read, and that saving a snapshot never destroys", async () => {
    const tools = await listedTools();

    for (const tool of tools) expect(typeof tool.annotations?.readOnlyHint).toBe("boolean");
    const byName = new Map(tools.map((tool) => [tool.name, tool.annotations]));
    for (const name of READ_ONLY_SNAPSHOT_TOOLS) {
      expect(byName.get(name)).toMatchObject({ destructiveHint: false, readOnlyHint: true });
    }
    expect(byName.get("ari_snapshot")).toMatchObject({ destructiveHint: false, readOnlyHint: false });
  });
});

describe("the human-only operations", () => {
  test("name commands that exist, so the list cannot rot", async () => {
    const help = await ariJson<{ commands: CommandNode[] }>(repo, ["--help"]);
    const paths = commandPaths(help.commands);

    for (const { command } of HUMAN_ONLY_OPERATIONS) expect(paths).toContain(command);
  });

  test("have no tool, no tool name and no tool argument, and a guessed tool name is unknown", async () => {
    const guesses = HUMAN_ONLY_OPERATIONS.map(({ operation }) => ["ari", ...operation.split(" ")].join(NAME_SEPARATOR));
    const session = await mcpSession(repo, [
      { id: 0, jsonrpc: "2.0", method: "tools/list", params: { _meta: MODERN_META } },
      ...guesses.map((name, index) => modernCall(index + 1, name)),
    ]);

    const tools = toolsOf(session.messages);
    const verbs = HUMAN_ONLY_OPERATIONS.map(({ verb }) => verb);
    for (const tool of tools) {
      expect(nameWords(tool.name).filter((word) => verbs.includes(word))).toEqual([]);
      expect(Object.keys(tool.inputSchema.properties).filter((key) => verbs.includes(key))).toEqual([]);
    }
    guesses.forEach((name, index) => {
      expect(byId(session.messages, index + 1)?.error).toMatchObject({ message: `Unknown tool: ${name}` });
    });
  });
});
