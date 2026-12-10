import { beforeEach, describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { ari } from "../helpers/cli";
import { createRepo, perTestRepo } from "../helpers/git-repo";
import { installationPath, installer, prepareInstallation } from "../helpers/installation";

type Report = {
  targets: { kind: string }[];
  warnings: { code: string }[];
  checks: { name: string; detail: string }[];
  next: string[];
};
type Check = { name: string; status: string; detail: string; hint: string | null };

const ALL_AGENTS = ["claude", "codex", "gemini", "cursor", "copilot"];
const HOOK_AGENTS = [...ALL_AGENTS, "git"];
const MCP_ENTRY = "mcpServers";
const TOML_BLOCK = "# ari:begin";
const SKILL_FILE = "SKILL.md";
const LEGACY_RECEIPTS = ["mcp.json", "skills.json"];

const repo = perTestRepo(() => createRepo({ initialise: false }));
const { install, installJson } = installer<Report>(() => repo);

beforeEach(async () => {
  await prepareInstallation(repo);
});

function files(directory: string): string[] {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { recursive: true })
    .map(String)
    .filter((file) => !file.startsWith(".git/objects") && statSync(join(directory, file)).isFile());
}

function expectNoLegacyWrites(): void {
  const home = join(repo.parent, "home");
  for (const base of [repo.root, home]) {
    for (const file of files(base)) {
      expect(file.endsWith(SKILL_FILE), file).toBe(false);
      const text = readFileSync(join(base, file), "utf8");
      expect(text.includes(MCP_ENTRY), file).toBe(false);
      expect(text.includes(TOML_BLOCK), file).toBe(false);
    }
  }
  for (const receipts of [join(repo.root, ".git/ari"), join(home, ".ari/receipts")]) {
    for (const name of LEGACY_RECEIPTS) expect(existsSync(join(receipts, name)), name).toBe(false);
  }
}

async function doctorChecks(): Promise<Check[]> {
  const result = await ari(repo, ["doctor", "--json"], { env: { PATH: installationPath(repo) } });
  return (JSON.parse(result.stdout) as { checks: Check[] }).checks;
}

describe("what ari writes now", () => {
  test("ari install with every agent writes no skill, MCP entry or TOML block, and reports none", async () => {
    const { report, result } = await installJson(["--agent", ALL_AGENTS.join(","), "--yes"]);

    expect(result.exitCode).toBe(0);
    expectNoLegacyWrites();
    expect(report.targets.filter((row) => row.kind === "mcp" || row.kind === "skill")).toEqual([]);
    const codes = report.warnings.map((warning) => warning.code);
    expect(codes).not.toContain("claude-user-mcp");
    expect(codes).not.toContain("skill-twice");
    expect(report.checks.some((check) => check.name.includes("mcp serve") || check.detail.includes("mcp serve"))).toBe(
      false,
    );
    expect(report.next).not.toContain("ari setup");
  });

  test("ari install with every agent's hooks writes none of them, has no mcp or skills field and names ari task --new next", async () => {
    const json = await ari(repo, ["install", "--agent", ALL_AGENTS.join(","), "--hooks", "--json"]);
    expect(json.exitCode).toBe(0);
    const document = JSON.parse(json.stdout) as Record<string, unknown>;
    expect(Object.keys(document).sort()).toEqual([
      "agents",
      "check",
      "checks",
      "dryRun",
      "gitHooks",
      "next",
      "ok",
      "resume",
      "root",
      "routing",
      "targets",
      "upToDate",
      "warnings",
    ]);
    expectNoLegacyWrites();

    const text = await ari(repo, ["install"]);
    expect(text.stdout).toContain('next: ari task --new "Describe the first task"');
  });

  test.each(HOOK_AGENTS)("ari install for the %s hooks writes none of them", async (agent) => {
    expect((await ari(repo, ["install"])).exitCode).toBe(0);

    const flags = agent === "git" ? ["--git-hooks"] : ["--agent", agent, "--hooks"];
    expect((await ari(repo, ["install", ...flags])).exitCode).toBe(0);

    expectNoLegacyWrites();
  });

  test.each([
    ["install --mcp", ["install", "--mcp", "--yes"]],
    ["install --skills", ["install", "--skills", "--yes"]],
    ["install --scope user", ["install", "--scope", "user", "--yes"]],
    ["install --init", ["install", "--init"]],
  ])("ari %s is an unknown option", async (_name, argv) => {
    const result = await ari(repo, argv, { env: { PATH: installationPath(repo) } });

    expect(result.exitCode).toBe(2);
    expect(result.stderr.toLowerCase()).toContain("unknown option");
    expectNoLegacyWrites();
  });

  test.each([
    ["init --mcp claude", ["init", "--mcp", "claude"]],
    ["init --skills claude", ["init", "--skills", "claude"]],
  ])("ari %s is the retired ari init", async (_name, argv) => {
    const result = await ari(repo, [...argv, "--json"], { env: { PATH: installationPath(repo) } });

    expect(result.exitCode).toBe(2);
    expect(JSON.parse(result.stdout).error).toMatchObject({
      _tag: "RetiredCommand",
      message: '"ari init" was removed',
    });
    expectNoLegacyWrites();
  });
});

describe("ari doctor without the MCP server and the skills", () => {
  test("has no ari mcp serve check, no MCP or skill coverage warning, and says when no hooks are installed", async () => {
    expect((await ari(repo, ["install"])).exitCode).toBe(0);

    const bare = await doctorChecks();
    expect(bare.find((check) => check.name === "agents")).toMatchObject({
      detail: "no agent is set up here: no hooks are installed",
      status: "warn",
    });

    expect((await install(["--agent", "claude,codex", "--yes"])).exitCode).toBe(0);
    const installed = await doctorChecks();
    for (const check of [...bare, ...installed]) {
      expect(check.name).not.toContain("mcp serve");
      expect(check.name).not.toContain("MCP server");
      expect(check.name).not.toContain("skill");
    }
  });
});
