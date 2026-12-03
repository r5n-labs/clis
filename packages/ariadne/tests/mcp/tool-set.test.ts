import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { ariJson } from "../helpers/cli";
import { seededRepo, type TestRepo } from "../helpers/git-repo";
import { byId, MODERN_META, mcpSession, modernCall, PINNED_TOOLS, type RpcMessage } from "./helpers";

type ListedTool = {
  name: string;
  annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean };
  inputSchema: { properties: Record<string, unknown> };
};
type CommandNode = { path: string; commands?: CommandNode[] };

type HumanOnlyOperation = { operation: string; command: string; verb: string };

const HUMAN_ONLY_OPERATIONS: readonly HumanOnlyOperation[] = [
  { command: "ari approve", operation: "approve", verb: "approve" },
  { command: "ari amend", operation: "amend", verb: "amend" },
  { command: "ari resolve", operation: "resolve", verb: "resolve" },
  { command: "ari trust", operation: "trust", verb: "trust" },
  { command: "ari install", operation: "install", verb: "install" },
  { command: "ari uninstall", operation: "uninstall", verb: "uninstall" },
  { command: "ari snapshot restore", operation: "snapshot restore", verb: "restore" },
  { command: "ari sleep", operation: "sleep apply", verb: "apply" },
  { command: "ari knowledge restore", operation: "knowledge restore", verb: "restore" },
];
const READ_ONLY_SNAPSHOT_TOOLS = ["ari_snapshot_list", "ari_snapshot_show"];
const NAME_SEPARATOR = "_";

let repo: TestRepo;

beforeEach(async () => {
  repo = await seededRepo({ "README.md": "# fixture\n" });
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
  test("is the pinned set", async () => {
    const tools = await listedTools();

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
