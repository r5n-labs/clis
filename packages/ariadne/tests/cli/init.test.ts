import { describe, expect, test } from "bun:test";
import { chmodSync, existsSync, lstatSync, statSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { PREVIOUS_AGENTS_BLOCK } from "../helpers/agents-block";
import { ari, ariJson, expectOk } from "../helpers/cli";
import { createRepo, perTestRepo } from "../helpers/git-repo";

type InitResult = {
  config: string;
  pack: string;
  agentsMd: { path: string; action: string };
  hooks: { agent: string; action: string }[];
};

const BEGIN = "<!-- ari:begin -->";
const PERMISSION_BITS = 0o777;
const GROUP_WRITABLE = 0o664;
const END = "<!-- ari:end -->";

const repo = perTestRepo(() => createRepo({ initialise: false }));

describe("ari init", () => {
  test("creates the config and an agent-neutral AGENTS.md block that describes the loop", async () => {
    const result = await ariJson<InitResult>(repo, ["init"]);

    expect(result).toMatchObject({
      agentsMd: { action: "created", path: "AGENTS.md" },
      config: "created",
      pack: "basic",
    });
    expect(JSON.parse(repo.read(".ari/config.json")).pack).toBe("basic");
    const agents = repo.read("AGENTS.md");
    expect(agents.startsWith(`${BEGIN}\n`)).toBe(true);
    expect(agents.endsWith(`${END}\n`)).toBe(true);
    for (const command of ["ari next", "ari check", "ari done", "ari note", "ari context"]) {
      expect(agents).toContain(command);
    }
  });

  test("names ari setup as the next step only when it wrote a skill for Claude Code", async () => {
    const bare = await ari(repo, ["init"]);
    expect(bare.stdout).toContain('Next: ari new "<title>"');
    expect(bare.stdout).not.toContain("ari setup");

    const codex = await ari(repo, ["init", "--skills", "codex"]);
    expect(codex.stdout).toContain('Next: ari new "<title>"');
    expect(codex.stdout).not.toContain("ari setup");

    const claude = await ari(repo, ["init", "--skills", "claude"]);
    expect(claude.stdout).toContain('Next: ari setup, then ari new "<title>"');

    const again = await ari(repo, ["init", "--skills", "claude"]);
    expect(again.stdout).toContain('Next: ari setup, then ari new "<title>"');
  });

  test("is idempotent: a second run changes no byte", async () => {
    await expectOk(repo, ["init", "--agents", "claude"]);
    const agents = repo.read("AGENTS.md");
    const settings = repo.read(".claude/settings.json");
    const config = repo.read(".ari/config.json");

    const again = await ariJson<InitResult>(repo, ["init", "--agents", "claude"]);

    expect(again).toMatchObject({ agentsMd: { action: "unchanged" }, config: "unchanged" });
    expect(again.hooks).toEqual([expect.objectContaining({ action: "unchanged", agent: "claude" })]);
    expect(repo.read("AGENTS.md")).toBe(agents);
    expect(repo.read(".claude/settings.json")).toBe(settings);
    expect(repo.read(".ari/config.json")).toBe(config);
  });

  test("updates an existing block in place and keeps the rest of AGENTS.md", async () => {
    repo.write("AGENTS.md", `# Project rules\n\nUse tabs.\n\n${BEGIN}\nstale text\n${END}\n\n## Footer\n`);

    const result = await ariJson<InitResult>(repo, ["init"]);

    expect(result.agentsMd.action).toBe("updated");
    const agents = repo.read("AGENTS.md");
    expect(agents.startsWith("# Project rules\n\nUse tabs.\n\n<!-- ari:begin -->\n## Ariadne")).toBe(true);
    expect(agents.endsWith(`${END}\n\n## Footer\n`)).toBe(true);
    expect(agents).not.toContain("stale text");
  });

  test("refreshes a block written by the previous ari, and doctor says it is outdated first", async () => {
    await expectOk(repo, ["init"]);
    const current = repo.read("AGENTS.md");
    const previous = `${PREVIOUS_AGENTS_BLOCK}\n`;
    repo.write("AGENTS.md", `# Rules\n\n${previous}\n## Footer\n`);

    const doctor = JSON.parse((await ari(repo, ["doctor", "--json"])).stdout) as {
      checks: { name: string; status: string; hint: string | null }[];
    };
    expect(doctor.checks.find((check) => check.name === "AGENTS.md block")).toMatchObject({
      hint: "ari init",
      status: "warn",
    });

    const result = await ariJson<InitResult>(repo, ["init"]);

    expect(result.agentsMd.action).toBe("updated");
    const agents = repo.read("AGENTS.md");
    expect(agents).toBe(`# Rules\n\n${current}\n## Footer\n`);
    expect(agents).toContain("`ari snapshot`");
    expect(agents).toContain("`ari skills list`");
    expect((await ariJson<InitResult>(repo, ["init"])).agentsMd.action).toBe("unchanged");
    const after = JSON.parse((await ari(repo, ["doctor", "--json"])).stdout) as {
      checks: { name: string; status: string }[];
    };
    expect(after.checks.find((item) => item.name === "AGENTS.md block")?.status).toBe("ok");
  });

  test("leaves markers that the user's own text only mentions alone", async () => {
    const prose = `# Rules\n\nNever edit between \`${BEGIN}\` and \`${END}\`.\n`;
    const example = `\n\`\`\`\`md\n\`\`\`\n${BEGIN}\nexample\n${END}\n\`\`\`\`\n`;
    repo.write("AGENTS.md", `${prose}${example}`);

    await expectOk(repo, ["init"]);

    const agents = repo.read("AGENTS.md");
    expect(agents.startsWith(`${prose}${example}\n${BEGIN}\n## Ariadne`)).toBe(true);
    expect((await ariJson<InitResult>(repo, ["init"])).agentsMd.action).toBe("unchanged");
  });

  test("inline code in triple backticks above the block does not hide the block", async () => {
    const before = "```bun test``` runs the tests.\n\n";
    const after = "\n```sh\nbun test\n```\n";
    repo.write("AGENTS.md", `${before}${BEGIN}\nstale text\n${END}\n${after}`);

    expect((await ariJson<InitResult>(repo, ["init"])).agentsMd.action).toBe("updated");

    const agents = repo.read("AGENTS.md");
    expect(agents.split(BEGIN)).toHaveLength(2);
    expect(agents.startsWith(`${before}${BEGIN}\n## Ariadne`)).toBe(true);
    expect(agents.endsWith(`${END}\n${after}`)).toBe(true);
  });

  test("appends the block to an AGENTS.md without one", async () => {
    repo.write("AGENTS.md", "# Project rules");
    await expectOk(repo, ["init"]);
    expect(repo.read("AGENTS.md").startsWith(`# Project rules\n\n${BEGIN}\n`)).toBe(true);
  });

  test("writes the block through a symlinked AGENTS.md and keeps the link", async () => {
    repo.write("CLAUDE.md", "# Claude rules\n");
    symlinkSync("CLAUDE.md", join(repo.root, "AGENTS.md"));

    expect((await ariJson<InitResult>(repo, ["init"])).agentsMd.action).toBe("updated");

    expect(lstatSync(join(repo.root, "AGENTS.md")).isSymbolicLink()).toBe(true);
    expect(repo.read("CLAUDE.md").startsWith(`# Claude rules\n\n${BEGIN}\n`)).toBe(true);
  });

  test("keeps the permission bits of AGENTS.md and the config when it rewrites them", async () => {
    await expectOk(repo, ["init"]);
    repo.write("AGENTS.md", "# Project rules\n");
    chmodSync(join(repo.root, "AGENTS.md"), GROUP_WRITABLE);
    chmodSync(join(repo.root, ".ari/config.json"), GROUP_WRITABLE);

    await expectOk(repo, ["init", "--pack", "tdd"]);

    expect(statSync(join(repo.root, "AGENTS.md")).mode & PERMISSION_BITS).toBe(GROUP_WRITABLE);
    expect(statSync(join(repo.root, ".ari/config.json")).mode & PERMISSION_BITS).toBe(GROUP_WRITABLE);
  });

  test("refuses to guess with a damaged block", async () => {
    repo.write("AGENTS.md", `${END}\nrules\n${BEGIN}\n`);
    const result = await ari(repo, ["init"]);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("damaged ari block");
    expect(repo.read("AGENTS.md")).toBe(`${END}\nrules\n${BEGIN}\n`);
  });

  test("--pack sets the default pack, and an unknown pack is refused", async () => {
    expect((await ariJson<InitResult>(repo, ["init", "--pack", "tdd"])).pack).toBe("tdd");
    expect(JSON.parse(repo.read(".ari/config.json")).pack).toBe("tdd");

    const unknown = await ari(repo, ["init", "--pack", "waterfall"]);
    expect(unknown.exitCode).toBe(1);
    expect(JSON.parse(repo.read(".ari/config.json")).pack).toBe("tdd");
  });

  test("an unknown pack on a fresh repository writes nothing", async () => {
    const result = await ari(repo, ["init", "--pack", "waterfall"]);
    expect(result.exitCode).toBe(1);
    expect(existsSync(join(repo.root, ".ari"))).toBe(false);
  });

  test("an unknown agent is a usage error and writes nothing", async () => {
    const result = await ari(repo, ["init", "--agents", "claude,bogus"]);
    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain('Unknown agent "bogus"');
    expect(existsSync(join(repo.root, ".ari"))).toBe(false);
    expect(existsSync(join(repo.root, ".claude"))).toBe(false);
  });
});
