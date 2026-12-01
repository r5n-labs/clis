import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { ariJson, expectOk } from "../helpers/cli";
import { createRepo, type TestRepo } from "../helpers/git-repo";
import { contractText } from "../helpers/tasks";
import { byId, callTool, MODERN, MODERN_META, mcpSession, modernCall } from "./helpers";

type ToolListing = { tools: { name: string; inputSchema: { type: string; additionalProperties: boolean } }[] };

const TOOLS = [
  "ari_next",
  "ari_list",
  "ari_show",
  "ari_new",
  "ari_ready",
  "ari_start",
  "ari_check",
  "ari_done",
  "ari_note",
  "ari_context",
  "ari_block",
  "ari_knowledge_search",
];
const LEGACY_INIT = (id: number, protocolVersion: string): object => ({
  id,
  jsonrpc: "2.0",
  method: "initialize",
  params: { capabilities: {}, clientInfo: { name: "test", version: "1" }, protocolVersion },
});
const INITIALIZED = { jsonrpc: "2.0", method: "notifications/initialized" };

let repo: TestRepo;

beforeEach(async () => {
  repo = await createRepo({ initialise: false });
  repo.write("README.md", "# fixture\n");
  await repo.commitAll("base");
  await expectOk(repo, ["init"]);
});

afterEach(() => {
  repo.dispose();
});

describe("legacy clients (initialize handshake)", () => {
  test("negotiate the version they ask for, or the latest legacy one, and answer ping before initialize", async () => {
    const session = await mcpSession(repo, [
      { id: "p", jsonrpc: "2.0", method: "ping" },
      LEGACY_INIT(1, "2025-06-18"),
      INITIALIZED,
      { id: 2, jsonrpc: "2.0", method: "tools/list" },
      LEGACY_INIT(3, "2099-01-01"),
    ]);

    expect(session.exitCode).toBe(0);
    expect(session.messages).toHaveLength(4);
    expect(byId(session.messages, "p")?.result).toEqual({});
    expect(byId(session.messages, 1)?.result).toMatchObject({
      capabilities: { tools: { listChanged: false } },
      protocolVersion: "2025-06-18",
      serverInfo: { name: "ari", title: "Ariadne" },
    });
    expect(byId(session.messages, 1)?.result?.instructions).toContain("ari_next");
    const listing = byId(session.messages, 2)?.result as ToolListing & { resultType?: string };
    expect(listing.tools.map((tool) => tool.name)).toEqual(TOOLS);
    expect(listing.resultType).toBeUndefined();
    expect(byId(session.messages, 3)?.result?.protocolVersion).toBe("2025-11-25");
  });

  test("leave out structuredContent before 2025-06-18 and keep the text document", async () => {
    const session = await mcpSession(repo, [
      LEGACY_INIT(1, "2025-03-26"),
      INITIALIZED,
      { id: 2, jsonrpc: "2.0", method: "tools/call", params: { arguments: {}, name: "ari_next" } },
    ]);
    const result = byId(session.messages, 2)?.result;
    expect(result?.structuredContent).toBeUndefined();
    expect(JSON.parse(result?.content?.[0]?.text ?? "")).toEqual(await ariJson(repo, ["next"]));
  });

  test("refuse requests without per-request metadata before initialize", async () => {
    const session = await mcpSession(repo, [{ id: 1, jsonrpc: "2.0", method: "tools/list" }]);
    expect(session.messages[0]?.error?.code).toBe(-32602);
  });
});

describe("modern clients (per-request metadata)", () => {
  test("discover the server, list tools and call them statelessly", async () => {
    const session = await mcpSession(repo, [
      { id: 1, jsonrpc: "2.0", method: "server/discover", params: { _meta: MODERN_META } },
      { id: 2, jsonrpc: "2.0", method: "tools/list", params: { _meta: MODERN_META } },
      modernCall(3, "ari_list"),
    ]);

    expect(byId(session.messages, 1)?.result).toMatchObject({
      _meta: { "io.modelcontextprotocol/serverInfo": { name: "ari" } },
      capabilities: { tools: { listChanged: false } },
      resultType: "complete",
      supportedVersions: [MODERN, "2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"],
    });
    const listing = byId(session.messages, 2)?.result as ToolListing & Record<string, unknown>;
    expect(listing).toMatchObject({ cacheScope: "public", resultType: "complete" });
    expect(typeof listing.ttlMs).toBe("number");
    for (const tool of listing.tools) {
      expect(tool.inputSchema).toMatchObject({ additionalProperties: false, type: "object" });
    }
    expect(byId(session.messages, 3)?.result).toMatchObject({
      isError: false,
      resultType: "complete",
      structuredContent: { invalid: [], tasks: [] },
    });
  });

  test("answer an unsupported version with the supported ones, and a request without capabilities as invalid", async () => {
    const old = { ...MODERN_META, "io.modelcontextprotocol/protocolVersion": "1900-01-01" };
    const { "io.modelcontextprotocol/clientCapabilities": _, ...bare } = MODERN_META;
    const session = await mcpSession(repo, [
      { id: 1, jsonrpc: "2.0", method: "tools/list", params: { _meta: old } },
      { id: 2, jsonrpc: "2.0", method: "tools/list", params: { _meta: bare } },
      { id: 3, jsonrpc: "2.0", method: "ping", params: { _meta: MODERN_META } },
    ]);

    expect(byId(session.messages, 1)?.error).toEqual({
      code: -32022,
      data: { requested: "1900-01-01", supported: [MODERN, "2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"] },
      message: "Unsupported protocol version",
    });
    expect(byId(session.messages, 2)?.error?.code).toBe(-32602);
    expect(byId(session.messages, 3)?.error?.code).toBe(-32601);
  });
});

describe("protocol errors", () => {
  test("cover malformed lines, batches, unknown methods and tools, and keep stdout for protocol messages", async () => {
    const session = await mcpSession(repo, [
      "{not json",
      "[]",
      { id: 1, jsonrpc: "2.0", method: "resources/list", params: { _meta: MODERN_META } },
      modernCall(2, "ari_approve", { id: "x" }),
      { jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 9 } },
      { id: 3, jsonrpc: "1.0", method: "tools/list" },
    ]);

    expect(session.messages.map((message) => message.error?.code)).toEqual([-32700, -32600, -32601, -32602, -32600]);
    expect(byId(session.messages, 2)?.error?.message).toBe("Unknown tool: ari_approve");
    for (const line of session.stdout.trimEnd().split("\n")) expect(() => JSON.parse(line)).not.toThrow();
  });

  test("report invalid tool arguments and failing services as tool errors with the CLI's error document", async () => {
    const session = await mcpSession(repo, [
      modernCall(1, "ari_show", { id: 7 }),
      modernCall(2, "ari_show", { extra: true, id: "x" }),
      modernCall(3, "ari_show", { id: "missing-task" }),
    ]);

    const invalid = byId(session.messages, 1)?.result;
    expect(invalid?.isError).toBe(true);
    expect(invalid?.structuredContent).toMatchObject({
      error: { _tag: "UsageError", exitCode: 2, message: "Invalid arguments: arguments.id must be a string" },
    });
    expect(byId(session.messages, 2)?.result?.structuredContent).toMatchObject({
      error: { message: expect.stringContaining('unknown key "extra"') },
    });
    const missing = await ariJson<object>(repo, ["show", "missing-task"]);
    expect(byId(session.messages, 3)?.result?.structuredContent).toEqual(missing);
  });

  test("find the repository from the client's working directory", async () => {
    mkdirSync(join(repo.root, "src"));
    const inside = await mcpSession(repo, [modernCall(1, "ari_next")], join(repo.root, "src"));
    expect(inside.messages[0]?.result?.isError).toBe(false);

    const outside = await mcpSession(repo, [modernCall(1, "ari_next")], repo.parent);
    expect(outside.messages[0]?.result).toMatchObject({
      isError: true,
      structuredContent: { error: { message: expect.stringContaining("is not inside a git working tree") } },
    });
  });
});

describe("the task loop over MCP", () => {
  test("creates, starts, checks and finishes a task with the same documents as the CLI", async () => {
    const created = await callTool<{ id: string; contractPath: string }>(repo, "ari_new", {
      scope: ["src/**"],
      title: "Add the feature",
    });
    expect(created.isError).toBe(false);
    const { contractPath, id } = created.data;
    repo.write(
      contractPath,
      contractText({
        checks: { feature: { run: "test -f src/feature.txt" } },
        criteria: [{ checks: ["feature"], id: "AC-1", text: "The feature file exists" }],
        scope: ["src/**"],
        title: "Add the feature",
      }),
    );
    await repo.commitAll("contract");

    expect((await callTool(repo, "ari_ready", { id })).data).toEqual({ id, status: "ready" });
    expect((await callTool(repo, "ari_next")).data).toEqual(await ariJson(repo, ["next"]));
    expect((await callTool<{ stage: string }>(repo, "ari_start", { id })).data.stage).toBe("implement");

    const failing = await callTool<{ ok: boolean }>(repo, "ari_check");
    expect(failing).toMatchObject({ data: { ok: false }, isError: true });

    await callTool(repo, "ari_note", { text: "The feature lives in src/feature.txt" });
    const note = await callTool(repo, "ari_note", { global: true, kind: "pattern", text: "Features are text files" });
    expect(note.data).toMatchObject({ entry: { kind: "pattern" }, target: "knowledge" });
    const search = await callTool<{ matches: unknown[] }>(repo, "ari_knowledge_search", { query: "features" });
    expect(search.data.matches).toHaveLength(1);

    repo.write("src/feature.txt", "done\n");
    const done = await callTool<{ outcome: string }>(repo, "ari_done");
    expect(done).toMatchObject({ data: { outcome: "done" }, isError: false });
    expect((await callTool(repo, "ari_list")).data).toEqual(await ariJson(repo, ["list"]));
  });

  test("ari_done reports a failing stage as a tool error and ari_block records the question", async () => {
    const created = await callTool<{ id: string; contractPath: string }>(repo, "ari_new", { title: "Fail first" });
    repo.write(
      created.data.contractPath,
      contractText({
        checks: { never: { run: "false" } },
        criteria: [{ checks: ["never"], id: "AC-1", text: "Never passes" }],
        scope: ["src/**"],
        title: "Fail first",
      }),
    );
    await repo.commitAll("contract");
    await callTool(repo, "ari_ready", { id: created.data.id });
    await callTool(repo, "ari_start", { id: created.data.id });

    const done = await callTool<{ outcome: string; attempts: number }>(repo, "ari_done");
    expect(done).toMatchObject({ data: { attempts: 1, outcome: "failed" }, isError: true });

    const blocked = await callTool(repo, "ari_block", { id: created.data.id, reason: "Is false ever true?" });
    expect(blocked.data).toEqual({ id: created.data.id, question: "Is false ever true?", status: "blocked" });
    const context = await callTool<{ task: string }>(repo, "ari_context", { budget: 2000, id: created.data.id });
    expect(context.data.task).toBe(created.data.id);
  });
});
