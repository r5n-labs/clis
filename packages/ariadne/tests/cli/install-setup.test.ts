import { describe, expect, test } from "bun:test";
import { chmodSync, existsSync, lstatSync, statSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { PREVIOUS_AGENTS_BLOCK } from "../helpers/agents-block";
import { ari, ariJson, expectOk } from "../helpers/cli";
import { createRepo, perTestRepo } from "../helpers/git-repo";

type Target = { agent: string | null; kind: string; file: string | null; key: string | null; action: string };
type InstallReport = { ok: boolean; targets: Target[]; next: string[] };

const BEGIN = "<!-- ari:begin -->";
const PERMISSION_BITS = 0o777;
const GROUP_WRITABLE = 0o664;
const END = "<!-- ari:end -->";

const repo = perTestRepo(() => createRepo({ initialise: false }));

function action(report: InstallReport, file: string, kind = "config"): string | undefined {
  return report.targets.find((target) => target.file === file && target.kind === kind)?.action;
}

function pack(): string {
  return JSON.parse(repo.read(".ari/config.json")).pack;
}

describe("a bare ari install sets ari up", () => {
  test("creates the config and an agent-neutral AGENTS.md block that describes the loop", async () => {
    const result = await ariJson<InstallReport>(repo, ["install"]);

    expect(result.ok).toBe(true);
    expect(action(result, "AGENTS.md")).toBe("created");
    expect(action(result, ".ari/config.json")).toBe("created");
    expect(result.targets.map((target) => target.kind)).toEqual(["config", "config"]);
    expect(pack()).toBe("basic");
    const agents = repo.read("AGENTS.md");
    expect(agents.startsWith(`${BEGIN}\n`)).toBe(true);
    expect(agents.endsWith(`${END}\n`)).toBe(true);
    for (const command of ["ari next", "ari check", "ari done", "ari note", "ari context"]) {
      expect(agents).toContain(command);
    }
  });

  test("names ari task --new as the next step, and reports the auto memory key it adds for Claude Code", async () => {
    const bare = await ari(repo, ["install"]);
    expect(bare.stdout).toContain('next: ari task --new "Describe the first task"');

    const claude = await ari(repo, ["install", "--agent", "claude", "--hooks"]);
    expect(claude.exitCode).toBe(0);
    expect(claude.stdout).toContain('next: ari task --new "Describe the first task"');
    expect(claude.stdout).toMatch(/created\s+\.claude\/settings\.json\s+claude memory autoMemoryEnabled/);
    expect(claude.stdout).not.toContain("ari setup");
  });

  test("is idempotent: a second run changes no byte", async () => {
    await expectOk(repo, ["install", "--agent", "claude", "--hooks"]);
    const agents = repo.read("AGENTS.md");
    const settings = repo.read(".claude/settings.json");
    const config = repo.read(".ari/config.json");

    const again = await ariJson<InstallReport>(repo, ["install", "--agent", "claude", "--hooks"]);

    expect(again.targets.map(({ action: done, kind }) => [kind, done])).toEqual([
      ["hooks", "unchanged"],
      ["memory", "unchanged"],
    ]);
    expect(await ariJson<InstallReport>(repo, ["install"])).toMatchObject({
      targets: [{ action: "unchanged" }, { action: "unchanged" }],
    });
    expect(repo.read("AGENTS.md")).toBe(agents);
    expect(repo.read(".claude/settings.json")).toBe(settings);
    expect(repo.read(".ari/config.json")).toBe(config);
  });

  test("updates an existing block in place and keeps the rest of AGENTS.md", async () => {
    repo.write("AGENTS.md", `# Project rules\n\nUse tabs.\n\n${BEGIN}\nstale text\n${END}\n\n## Footer\n`);

    const result = await ariJson<InstallReport>(repo, ["install"]);

    expect(action(result, "AGENTS.md")).toBe("updated");
    const agents = repo.read("AGENTS.md");
    expect(agents.startsWith("# Project rules\n\nUse tabs.\n\n<!-- ari:begin -->\n## Ariadne")).toBe(true);
    expect(agents.endsWith(`${END}\n\n## Footer\n`)).toBe(true);
    expect(agents).not.toContain("stale text");
  });

  test("refreshes a block written by the previous ari, and doctor says it is outdated first", async () => {
    await expectOk(repo, ["install"]);
    const current = repo.read("AGENTS.md");
    const previous = `${PREVIOUS_AGENTS_BLOCK}\n`;
    repo.write("AGENTS.md", `# Rules\n\n${previous}\n## Footer\n`);

    const doctor = JSON.parse((await ari(repo, ["doctor", "--json"])).stdout) as {
      checks: { name: string; status: string; hint: string | null }[];
    };
    expect(doctor.checks.find((check) => check.name === "AGENTS.md block")).toMatchObject({
      hint: "ari install",
      status: "warn",
    });

    const result = await ariJson<InstallReport>(repo, ["install"]);

    expect(action(result, "AGENTS.md")).toBe("updated");
    const agents = repo.read("AGENTS.md");
    expect(agents).toBe(`# Rules\n\n${current}\n## Footer\n`);
    expect(agents).toContain("`ari memory --snapshot`");
    expect(agents).not.toContain("skills");
    expect(action(await ariJson<InstallReport>(repo, ["install"]), "AGENTS.md")).toBe("unchanged");
    const after = JSON.parse((await ari(repo, ["doctor", "--json"])).stdout) as {
      checks: { name: string; status: string }[];
    };
    expect(after.checks.find((item) => item.name === "AGENTS.md block")?.status).toBe("ok");
  });

  test("leaves markers that the user's own text only mentions alone", async () => {
    const prose = `# Rules\n\nNever edit between \`${BEGIN}\` and \`${END}\`.\n`;
    const example = `\n\`\`\`\`md\n\`\`\`\n${BEGIN}\nexample\n${END}\n\`\`\`\`\n`;
    repo.write("AGENTS.md", `${prose}${example}`);

    await expectOk(repo, ["install"]);

    const agents = repo.read("AGENTS.md");
    expect(agents.startsWith(`${prose}${example}\n${BEGIN}\n## Ariadne`)).toBe(true);
    expect(action(await ariJson<InstallReport>(repo, ["install"]), "AGENTS.md")).toBe("unchanged");
  });

  test("inline code in triple backticks above the block does not hide the block", async () => {
    const before = "```bun test``` runs the tests.\n\n";
    const after = "\n```sh\nbun test\n```\n";
    repo.write("AGENTS.md", `${before}${BEGIN}\nstale text\n${END}\n${after}`);

    expect(action(await ariJson<InstallReport>(repo, ["install"]), "AGENTS.md")).toBe("updated");

    const agents = repo.read("AGENTS.md");
    expect(agents.split(BEGIN)).toHaveLength(2);
    expect(agents.startsWith(`${before}${BEGIN}\n## Ariadne`)).toBe(true);
    expect(agents.endsWith(`${END}\n${after}`)).toBe(true);
  });

  test("appends the block to an AGENTS.md without one", async () => {
    repo.write("AGENTS.md", "# Project rules");
    await expectOk(repo, ["install"]);
    expect(repo.read("AGENTS.md").startsWith(`# Project rules\n\n${BEGIN}\n`)).toBe(true);
  });

  test("writes the block through a symlinked AGENTS.md and keeps the link", async () => {
    repo.write("CLAUDE.md", "# Claude rules\n");
    symlinkSync("CLAUDE.md", join(repo.root, "AGENTS.md"));

    expect(action(await ariJson<InstallReport>(repo, ["install"]), "AGENTS.md")).toBe("updated");

    expect(lstatSync(join(repo.root, "AGENTS.md")).isSymbolicLink()).toBe(true);
    expect(repo.read("CLAUDE.md").startsWith(`# Claude rules\n\n${BEGIN}\n`)).toBe(true);
  });

  test("keeps the permission bits of AGENTS.md and the config when it rewrites them", async () => {
    await expectOk(repo, ["install"]);
    repo.write("AGENTS.md", "# Project rules\n");
    chmodSync(join(repo.root, "AGENTS.md"), GROUP_WRITABLE);
    chmodSync(join(repo.root, ".ari/config.json"), GROUP_WRITABLE);

    await expectOk(repo, ["install", "--pack", "tdd"]);

    expect(statSync(join(repo.root, "AGENTS.md")).mode & PERMISSION_BITS).toBe(GROUP_WRITABLE);
    expect(statSync(join(repo.root, ".ari/config.json")).mode & PERMISSION_BITS).toBe(GROUP_WRITABLE);
  });

  test("refuses to guess with a damaged block", async () => {
    repo.write("AGENTS.md", `${END}\nrules\n${BEGIN}\n`);
    const result = await ari(repo, ["install"]);
    expect(result.exitCode).toBe(1);
    expect(result.stdout).toContain("The AGENTS.md block in AGENTS.md is damaged");
    expect(repo.read("AGENTS.md")).toBe(`${END}\nrules\n${BEGIN}\n`);
  });

  test("--pack sets the default pack, and an unknown pack is refused", async () => {
    expect((await ariJson<InstallReport>(repo, ["install", "--pack", "tdd"])).ok).toBe(true);
    expect(pack()).toBe("tdd");

    const unknown = await ari(repo, ["install", "--pack", "waterfall"]);
    expect(unknown.exitCode).toBe(2);
    expect(unknown.stderr).toContain('Unknown pack "waterfall"');
    expect(pack()).toBe("tdd");
  });

  test("an unknown pack on a fresh repository writes nothing", async () => {
    const result = await ari(repo, ["install", "--pack", "waterfall"]);
    expect(result.exitCode).toBe(2);
    expect(existsSync(join(repo.root, ".ari"))).toBe(false);
  });

  test("an unknown agent is a usage error and writes nothing", async () => {
    const result = await ari(repo, ["install", "--agent", "claude,bogus", "--hooks"]);
    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain('ari install has no agent "bogus"');
    expect(existsSync(join(repo.root, ".ari"))).toBe(false);
    expect(existsSync(join(repo.root, ".claude"))).toBe(false);
  });
});
