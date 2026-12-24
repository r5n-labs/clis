import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { MCP_PROJECT_BEFORE, MCP_USER_BEFORE } from "../fixtures/ari-0.7/mcp";
import {
  type LegacyScope,
  legacyHome,
  legacyMcpFiles,
  legacyPlace,
  legacySkillFiles,
  writeFiles,
  writeLegacy,
} from "../helpers/ari-0.7";
import { type AriResult, ari } from "../helpers/cli";
import { createRepo, perTestRepo } from "../helpers/git-repo";
import { ariAtHome } from "../helpers/user-scope";

type Check = { name: string; status: string; detail: string; hint: string | null };
type Doctor = { checks: Check[] };
type Install = { warnings: { code: string; message: string; fix: string }[] };
type Help = { suggestions: { command: string; reason: string }[] };

const PROJECT_COMMAND = "ari uninstall --mcp --skills --yes";
const LEGACY_COMMAND = /^ari uninstall --(?:mcp|skills)/;
const USER_COMMAND = "ari uninstall --mcp --skills --scope user --yes";
const CLAUDE_USER_FIX = "claude mcp remove --scope user ari";
const CLAUDE_LOCAL_FIX = "claude mcp remove --scope local ari";
const LEGACY_NAMES = [
  "legacy MCP servers",
  "legacy skills",
  "legacy MCP servers (user)",
  "legacy skills (user)",
  "legacy MCP servers (Claude Code)",
];
const FOREIGN_SKILL = "---\nname: ariadne-review\ndescription: My own review notes\n---\nMine.\n";
const ARI_SERVER = { args: ["mcp", "serve"], command: "ari" };
const OTHER_SERVER = { args: ["--stdio"], command: "docs-server" };

const repo = perTestRepo(() => createRepo());

async function json<T>(args: readonly string[], env: Record<string, string> = {}): Promise<T> {
  const result = await ari(repo, [...args, "--json"], { env });
  if (result.stdout.length === 0) throw new Error(`ari ${args.join(" ")} printed nothing: ${result.stderr}`);
  return JSON.parse(result.stdout) as T;
}

function legacySuggestions(help: Help): string[] {
  return help.suggestions.map((suggestion) => suggestion.command).filter((command) => LEGACY_COMMAND.test(command));
}

function legacyChecks(report: Doctor): Check[] {
  return report.checks.filter((check) => LEGACY_NAMES.includes(check.name));
}

function legacyWarning(report: Install): Install["warnings"][number] | undefined {
  return report.warnings.find((warning) => warning.code === "legacy-integrations");
}

function read(base: string, file: string): string | null {
  const path = join(base, file);
  return existsSync(path) ? readFileSync(path, "utf8") : null;
}

function receipts(scope: LegacyScope): (string | null)[] {
  const place = legacyPlace(repo, scope);
  return ["mcp.json", "skills.json"].map((name) => read(place.receipts, name));
}

async function uninstall(scope: LegacyScope): Promise<AriResult> {
  const where = scope === "user" ? ["--scope", "user"] : [];
  return ariAtHome(repo, ["uninstall", "--mcp", "--skills", ...where, "--yes"]);
}

function expectRestored(scope: LegacyScope, before: Readonly<Record<string, string>>): void {
  const { base } = legacyPlace(repo, scope);
  for (const file of Object.keys(legacyMcpFiles(scope))) expect(read(base, file)).toBe(before[file] ?? null);
  for (const file of Object.keys(legacySkillFiles())) expect(read(base, file)).toBeNull();
  for (const directory of [".claude/skills", ".agents/skills", ".gemini/skills", ".cursor/skills"]) {
    expect(existsSync(join(base, directory))).toBe(false);
  }
}

function writeClaudeState(withAri: boolean): string {
  const servers = withAri ? { ari: ARI_SERVER, docs: OTHER_SERVER } : { docs: OTHER_SERVER };
  const local = withAri ? { ari: ARI_SERVER } : {};
  const text = `${JSON.stringify(
    { mcpServers: servers, numStartups: 3, projects: { [repo.root]: { allowedTools: [], mcpServers: local } } },
    null,
    2,
  )}\n`;
  writeFiles(legacyHome(repo), { ".claude.json": text });
  return text;
}

describe("what ari 0.7 left in the repository and the home directory", () => {
  test("doctor, install and ari --help name it, with the project row first and only the flags for what was found", async () => {
    writeLegacy(repo, "project");
    writeLegacy(repo, "user");

    const doctor = await json<Doctor>(["doctor"]);
    expect(legacyChecks(doctor).map((check) => [check.name, check.status, check.hint])).toEqual([
      ["legacy MCP servers", "warn", PROJECT_COMMAND],
      ["legacy skills", "warn", PROJECT_COMMAND],
      ["legacy MCP servers (user)", "warn", USER_COMMAND],
      ["legacy skills (user)", "warn", USER_COMMAND],
    ]);

    const install = await json<Install>(["install", "--agent", "claude", "--hooks", "--dry-run"]);
    expect(legacyWarning(install)?.fix).toBe(`Run: ${PROJECT_COMMAND}; ${USER_COMMAND}`);

    const help = await json<Help>(["--help"]);
    expect(help.suggestions.map((suggestion) => suggestion.command).slice(0, 2)).toEqual([
      PROJECT_COMMAND,
      USER_COMMAND,
    ]);

    const located = await json<Help>(["--help"], { GIT_DIR: join(repo.root, ".git") });
    expect(located.suggestions.map((suggestion) => suggestion.command)).toEqual([USER_COMMAND]);
  });

  test("a scope with only skills or only MCP entries gets only that flag", async () => {
    writeLegacy(repo, "project", { mcp: false });
    writeLegacy(repo, "user", { skills: false });

    const help = await json<Help>(["--help"]);
    expect(legacySuggestions(help)).toEqual(["ari uninstall --skills --yes", "ari uninstall --mcp --scope user --yes"]);
  });

  test("ari uninstall --mcp --skills gives every file back byte for byte in each scope, and clears the receipts", async () => {
    writeLegacy(repo, "project");
    writeLegacy(repo, "user");

    expect((await uninstall("project")).exitCode).toBe(0);
    expectRestored("project", MCP_PROJECT_BEFORE);
    expect(receipts("project").every((text) => text === null || text.trim() === "{}")).toBe(true);
    expect(read(legacyHome(repo), ".codex/config.toml")).toBe(legacyMcpFiles("user")[".codex/config.toml"] ?? null);

    expect((await uninstall("user")).exitCode).toBe(0);
    expectRestored("user", MCP_USER_BEFORE);
    expect(receipts("user").every((text) => text === null || text.trim() === "{}")).toBe(true);

    const doctor = await json<Doctor>(["doctor"]);
    expect(legacyChecks(doctor)).toEqual([]);
    expect(legacySuggestions(await json<Help>(["--help"]))).toEqual([]);
  });

  test("an edited file loses only ari's entry or block, and a skill without ari's marker stays", async () => {
    writeLegacy(repo, "project");
    const installed = legacyMcpFiles("project");
    const servers = (installed[".mcp.json"] ?? "").replace('"--stdio"', '"--stdio", "--verbose"');
    const toml = `${installed[".codex/config.toml"] ?? ""}\n[profiles.fast]\nmodel = "o4-mini"\n`;
    writeFiles(repo.root, {
      ".claude/skills/ariadne-review/SKILL.md": FOREIGN_SKILL,
      ".codex/config.toml": toml,
      ".mcp.json": servers,
    });

    expect((await uninstall("project")).exitCode).toBe(0);

    const mcp = JSON.parse(read(repo.root, ".mcp.json") ?? "{}");
    expect(mcp.mcpServers).toEqual({ docs: { args: ["--stdio", "--verbose"], command: "docs-server" } });
    const codex = read(repo.root, ".codex/config.toml") ?? "";
    expect(codex).toContain('[profiles.fast]\nmodel = "o4-mini"');
    expect(codex).not.toContain("mcp_servers.ari");
    expect(read(repo.root, ".claude/skills/ariadne-review/SKILL.md")).toBe(FOREIGN_SKILL);
    expect(read(repo.root, ".claude/skills/ariadne/SKILL.md")).toBeNull();
  });
});

describe("an ari server in Claude Code's own state file", () => {
  test("doctor and install name Claude Code's removal commands, help suggests nothing, and no command touches the file", async () => {
    const text = writeClaudeState(true);

    const doctor = await json<Doctor>(["doctor"]);
    const claude = legacyChecks(doctor);
    expect(claude.map((check) => [check.name, check.status])).toEqual([["legacy MCP servers (Claude Code)", "warn"]]);
    expect(claude[0]?.hint).toContain(CLAUDE_USER_FIX);
    expect(claude[0]?.hint).toContain(`run '${CLAUDE_LOCAL_FIX}' in ${repo.root}`);

    const install = await json<Install>(["install", "--agent", "claude", "--hooks", "--dry-run"]);
    expect(legacyWarning(install)?.fix).toBe(`Run: ${CLAUDE_USER_FIX}; run '${CLAUDE_LOCAL_FIX}' in ${repo.root}`);
    expect(legacySuggestions(await json<Help>(["--help"]))).toEqual([]);

    expect((await uninstall("project")).exitCode).toBe(0);
    expect((await uninstall("user")).exitCode).toBe(0);
    expect((await ari(repo, ["install", "--agent", "claude", "--hooks", "--yes"])).exitCode).toBe(0);
    expect(read(legacyHome(repo), ".claude.json")).toBe(text);

    writeClaudeState(false);
    expect(legacyChecks(await json<Doctor>(["doctor"]))).toEqual([]);
    const clean = await json<Install>(["install", "--agent", "claude", "--hooks", "--dry-run"]);
    expect(legacyWarning(clean)).toBeUndefined();
    expect(legacySuggestions(await json<Help>(["--help"]))).toEqual([]);
  });
});
