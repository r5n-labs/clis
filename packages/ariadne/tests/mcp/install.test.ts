import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { ari, ariJson, expectOk } from "../helpers/cli";
import { createRepo, type TestRepo } from "../helpers/git-repo";

type Change = { agent: string; scope: string; file: string; action: string; server: string };
type Listing = { agents: { agent: string; files: { scope: string; file: string; installed: boolean }[] }[] };

const SERVER = { args: ["mcp", "serve"], command: "ari" };
const CODEX_ORIGINAL = [
  "# team defaults",
  'model = "gpt-5.5"',
  "",
  "[mcp_servers.docs]",
  'command = "docs-mcp"',
  "",
  "[profiles.ci]",
  'approval_policy = "never"',
  "",
].join("\n");

let repo: TestRepo;

beforeEach(async () => {
  repo = await createRepo({ initialise: false });
  repo.write("README.md", "# fixture\n");
  await repo.commitAll("base");
});

afterEach(() => {
  repo.dispose();
});

function home(path: string): string {
  return join(repo.parent, "home", path);
}

function writeHome(path: string, text: string): void {
  mkdirSync(dirname(home(path)), { recursive: true });
  writeFileSync(home(path), text);
}

async function install(agent: string, ...rest: string[]): Promise<Change> {
  return ariJson<Change>(repo, ["mcp", "install", "--agent", agent, ...rest]);
}

async function uninstall(agent: string, ...rest: string[]): Promise<Change> {
  return ariJson<Change>(repo, ["mcp", "uninstall", "--agent", agent, ...rest]);
}

describe("JSON configurations", () => {
  test("claude: creates .mcp.json, changes no byte on a second install and removes it on uninstall", async () => {
    expect(await install("claude")).toEqual({
      action: "created",
      agent: "claude",
      file: ".mcp.json",
      scope: "project",
      server: "ari",
    });
    expect(JSON.parse(repo.read(".mcp.json"))).toEqual({ mcpServers: { ari: SERVER } });
    const bytes = repo.read(".mcp.json");

    expect((await install("claude")).action).toBe("unchanged");
    expect(repo.read(".mcp.json")).toBe(bytes);

    expect((await uninstall("claude")).action).toBe("removed");
    expect(existsSync(join(repo.root, ".mcp.json"))).toBe(false);
    expect((await uninstall("claude")).action).toBe("unchanged");
  });

  test.each([
    [
      "claude",
      ".mcp.json",
      '{\n  // shared servers\n  "mcpServers": {\n    "docs": { "command": "docs-mcp" }\n  }\n}\n',
    ],
    ["gemini", ".gemini/settings.json", '{\n\t"theme": "GitHub",\n\t"mcpServers": {}\n}\n'],
    ["cursor", ".cursor/mcp.json", '{"mcpServers":{"docs":{"type":"stdio","command":"docs-mcp"}}}'],
  ])("%s: merges into %s and uninstall gives the file back byte for byte", async (agent, file, original) => {
    repo.write(file, original);

    expect((await install(agent)).action).toBe("updated");
    const installed = repo.read(file);
    expect(installed).toContain('"serve"');
    if (original.includes("docs-mcp")) expect(installed).toContain("docs-mcp");
    if (original.includes("//")) expect(installed).toContain("// shared servers");

    expect((await uninstall(agent)).action).toBe("updated");
    expect(repo.read(file)).toBe(original);
  });

  test("gemini and cursor get their documented fields, and gemini keeps ari's hooks beside the server", async () => {
    await expectOk(repo, ["hooks", "install", "--agent", "gemini"]);
    await install("gemini");
    await install("cursor");

    const gemini = JSON.parse(repo.read(".gemini/settings.json"));
    expect(gemini.mcpServers.ari).toEqual({ ...SERVER, timeout: 900000 });
    expect(gemini.hooks.BeforeTool).toBeDefined();
    expect(JSON.parse(repo.read(".cursor/mcp.json")).mcpServers.ari).toEqual({ ...SERVER, type: "stdio" });

    await uninstall("gemini");
    const after = JSON.parse(repo.read(".gemini/settings.json"));
    expect(after.mcpServers).toBeUndefined();
    expect(after.hooks.BeforeTool).toBeDefined();
  });

  test("keeps the user's additions to ari's entry and other servers added after install", async () => {
    await install("claude");
    const settings = JSON.parse(repo.read(".mcp.json"));
    settings.mcpServers.ari.env = { ARI_DEBUG: "1" };
    settings.mcpServers.docs = { command: "docs-mcp" };
    repo.write(".mcp.json", `${JSON.stringify(settings, null, 2)}\n`);

    expect((await install("claude")).action).toBe("unchanged");
    expect((await uninstall("claude")).action).toBe("updated");
    expect(JSON.parse(repo.read(".mcp.json"))).toEqual({ mcpServers: { docs: { command: "docs-mcp" } } });
  });

  test("refuses a server named ari that ari did not write, and a file of the wrong shape", async () => {
    const foreign = '{ "mcpServers": { "ari": { "command": "something-else" } } }\n';
    repo.write(".mcp.json", foreign);
    const refused = await ari(repo, ["mcp", "install", "--agent", "claude"]);
    expect(refused.exitCode).toBe(1);
    expect(refused.stderr).toContain('already has an MCP server named "ari"');
    expect(repo.read(".mcp.json")).toBe(foreign);
    expect((await uninstall("claude")).action).toBe("unchanged");
    expect(repo.read(".mcp.json")).toBe(foreign);

    repo.write(".cursor/mcp.json", '{ "mcpServers": [] }\n');
    const wrong = await ari(repo, ["mcp", "install", "--agent", "cursor"]);
    expect(wrong.exitCode).toBe(1);
    expect(wrong.stderr).toContain('"mcpServers" value that is not an object');

    repo.write(".gemini/settings.json", "[1]\n");
    expect((await ari(repo, ["mcp", "install", "--agent", "gemini"])).stderr).toContain("does not hold a JSON object");
  });

  test("Claude Code's user scope is left to 'claude mcp add'", async () => {
    const result = await ari(repo, ["mcp", "install", "--agent", "claude", "--scope", "user", "--json"]);
    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stdout).error.hint).toContain("claude mcp add --scope user ari -- ari mcp serve");
  });
});

describe("Codex CLI's config.toml", () => {
  test("appends a managed block that parses as TOML, and uninstall gives the file back byte for byte", async () => {
    repo.write(".codex/config.toml", CODEX_ORIGINAL);

    expect((await install("codex")).action).toBe("updated");
    const text = repo.read(".codex/config.toml");
    const parsed = Bun.TOML.parse(text) as { mcp_servers: Record<string, unknown>; model: string };
    expect(parsed.mcp_servers.ari).toEqual({ ...SERVER, tool_timeout_sec: 900 });
    expect(parsed.mcp_servers.docs).toEqual({ command: "docs-mcp" });
    expect(text.startsWith(CODEX_ORIGINAL)).toBe(true);

    expect((await install("codex")).action).toBe("unchanged");
    expect(repo.read(".codex/config.toml")).toBe(text);

    expect((await uninstall("codex")).action).toBe("updated");
    expect(repo.read(".codex/config.toml")).toBe(CODEX_ORIGINAL);
  });

  test("without a receipt, uninstall removes only the block and keeps later edits and line endings", async () => {
    const crlf = 'model = "gpt-5.5"\r\n';
    repo.write(".codex/config.toml", crlf);
    await install("codex");
    const text = repo.read(".codex/config.toml");
    expect(text).toContain("# ari:end\r\n");
    repo.write(".codex/config.toml", `${text}\r\n[profiles.late]\r\nmodel = "o5"\r\n`);

    expect((await uninstall("codex")).action).toBe("updated");
    expect(repo.read(".codex/config.toml")).toBe(`${crlf}\r\n[profiles.late]\r\nmodel = "o5"\r\n`);
  });

  test.each([
    ["an unmanaged ari table", '[mcp_servers.ari]\ncommand = "other"\n', "outside ari's managed block"],
    ["invalid TOML", "model = \n", "is not valid TOML"],
    ["an inline table it cannot extend", 'mcp_servers = { docs = { command = "docs-mcp" } }\n', "without breaking it"],
    ["a damaged block", '# ari:end\n# ari:begin\nmodel = "x"\n', "damaged ari block"],
  ])("refuses %s and writes nothing", async (_, original, message) => {
    repo.write(".codex/config.toml", original);
    const result = await ari(repo, ["mcp", "install", "--agent", "codex"]);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain(message);
    expect(repo.read(".codex/config.toml")).toBe(original);
  });

  test("user scope writes ~/.codex/config.toml without touching the project", async () => {
    writeHome(".codex/config.toml", CODEX_ORIGINAL);

    const installed = await install("codex", "--scope", "user");
    expect(installed).toMatchObject({ action: "updated", file: "~/.codex/config.toml", scope: "user" });
    expect(existsSync(join(repo.root, ".codex"))).toBe(false);
    expect(readFileSync(home(".codex/config.toml"), "utf8")).toContain("[mcp_servers.ari]");

    const listing = await ariJson<Listing>(repo, ["mcp", "list"]);
    expect(listing.agents.find((agent) => agent.agent === "codex")?.files).toEqual([
      { file: ".codex/config.toml", installed: false, scope: "project" },
      { file: "~/.codex/config.toml", installed: true, scope: "user" },
    ]);

    expect((await uninstall("codex", "--scope", "user")).action).toBe("updated");
    expect(readFileSync(home(".codex/config.toml"), "utf8")).toBe(CODEX_ORIGINAL);
  });
});

describe("ari init --mcp", () => {
  test("registers the server with each agent, and an unknown agent writes nothing", async () => {
    const rejected = await ari(repo, ["init", "--mcp", "claude,copilot"]);
    expect(rejected.exitCode).toBe(2);
    expect(rejected.stderr).toContain('ari has no MCP integration for "copilot"');
    expect(existsSync(join(repo.root, ".ari"))).toBe(false);

    const result = await ariJson<{ mcp: Change[] }>(repo, ["init", "--agents", "claude", "--mcp", "claude,codex"]);
    expect(result.mcp.map(({ action, agent, file }) => ({ action, agent, file }))).toEqual([
      { action: "created", agent: "claude", file: ".mcp.json" },
      { action: "created", agent: "codex", file: ".codex/config.toml" },
    ]);
    expect(JSON.parse(repo.read(".claude/settings.json")).hooks).toBeDefined();
    expect((await ariJson<{ mcp: Change[] }>(repo, ["init", "--mcp", "claude"])).mcp[0]?.action).toBe("unchanged");
  });
});
