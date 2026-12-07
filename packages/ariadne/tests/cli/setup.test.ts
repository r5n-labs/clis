import { describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { version } from "../../package.json";
import { CONFIG_PATH, defaultConfigText } from "../../src/services/store";
import { installClaudeShim, setupPath } from "../helpers/claude-shim";
import { ari } from "../helpers/cli";
import { perTestRepo } from "../helpers/git-repo";
import { runSetup, setupRepo } from "../helpers/setup-session";

const EXECUTABLE_MODE = 0o755;
const INSTALL_HINT = "ari skills install --agent claude --skill ariadne-setup";
const PEOPLE_ONLY = ["approve", "amend", "resolve", "trust", "snapshot restore"];
const SPELLINGS = ["ari", "ari --json", "ari -j", "ariadne", "ariadne --json", "ariadne -j"];
const DENIED = [
  "Read(**/.env)",
  "Read(**/.env.*)",
  "Read(**/*.pem)",
  "Read(**/*.key)",
  "Edit(.ari/**)",
  "Edit(.claude/settings.json)",
  "Edit(.claude/settings.local.json)",
  "Edit(.mcp.json)",
  ...PEOPLE_ONLY.flatMap((command) => SPELLINGS.map((spelling) => `Bash(${spelling} ${command}:*)`)),
];
const HIDING_VARIABLES = ["CLAUDE_CODE_SIMPLE", "CLAUDE_CODE_SAFE_MODE", "CLAUDE_CODE_RESTRICTED"];
const ASKED = ["Edit(.agents/skills/**)"];

const repo = perTestRepo(setupRepo);

function script(path: string, body: string): void {
  repo.write(path, `#!/bin/sh\n${body}\n`);
  chmodSync(join(repo.root, path), EXECUTABLE_MODE);
}

describe("ari setup starts Claude Code", () => {
  test("with the fixed argv, from the repository root, and never with a command from the configuration", async () => {
    script("decoy.sh", `: > "${join(repo.parent, "decoy-ran")}"`);
    const config = JSON.parse(repo.read(CONFIG_PATH));
    config.agents = { claude: { command: [join(repo.root, "decoy.sh"), "{prompt}"] } };
    repo.write(CONFIG_PATH, JSON.stringify(config));
    const shim = installClaudeShim(repo);

    const result = await runSetup(repo, shim, { env: { ARI_TRUST_CONFIG: "1" } });

    expect(result.exitCode).toBe(0);
    const argv = shim.argv();
    expect(argv.slice(0, 4)).toEqual(["--permission-mode", "default", "--strict-mcp-config", "--settings"]);
    expect(argv.slice(5)).toEqual(["--", "/ariadne-setup"]);
    const settings = JSON.parse(argv[4] ?? "");
    expect(Object.keys(settings).sort()).toEqual(["env", "permissions"]);
    expect(settings.env).toEqual({ ARI_TRUST_CONFIG: "" });
    expect(Object.keys(settings.permissions).sort()).toEqual(["ask", "deny"]);
    expect(settings.permissions.deny).toEqual(DENIED);
    expect(settings.permissions.ask).toEqual(ASKED);
    expect(shim.cwd()).toBe(realpathSync(repo.root));
    expect(existsSync(join(repo.parent, "decoy-ran"))).toBe(false);
  });

  test("with a notice on stderr before the session and a report on stdout after it", async () => {
    const shim = installClaudeShim(repo, { script: "echo SESSION-STARTED >&2" });

    const result = await runSetup(repo, shim);

    expect(result.exitCode).toBe(0);
    for (const phrase of [
      "manual permission mode",
      "already trust",
      "No, exit",
      "environment",
      "ari doctor",
      "lists",
    ]) {
      expect(result.stderr).toContain(phrase);
    }
    expect(result.stderr.indexOf("No, exit")).toBeGreaterThan(-1);
    expect(result.stderr.indexOf("No, exit")).toBeLessThan(result.stderr.indexOf("SESSION-STARTED"));
    expect(result.stdout).toContain("Claude Code exited with code 0");
  });

  test("with the environment of the person minus ARI_TRUST_CONFIG, and only absolute entries in PATH", async () => {
    const shim = installClaudeShim(repo);
    const entries = ["rel-bin", "", shim.directory];
    const kept = {
      CLAUDE_CONFIG_DIR: join(repo.parent, "claude-config"),
      HTTPS_PROXY: "http://proxy.test:3128",
      TERM: "xterm",
    };

    const result = await runSetup(repo, shim, {
      env: { ARI_TRUST_CONFIG: "1", PATH: setupPath(repo, entries), ...kept },
    });

    expect(result.exitCode).toBe(0);
    const names = shim.names();
    for (const name of ["HOME", "PATH", ...Object.keys(kept)]) expect(names).toContain(name);
    expect(names).not.toContain("ARI_TRUST_CONFIG");
    const path = shim.path().split(":");
    expect(path.length).toBeGreaterThan(0);
    expect(path.every((entry) => isAbsolute(entry))).toBe(true);
    expect(result.stderr).toContain("2 relative PATH entries were left out");
    expect(result.stderr).toContain("rel-bin");
    expect(result.stderr).toContain("(empty)");
  });

  test("from the repository root also when ari starts in a subdirectory", async () => {
    const shim = installClaudeShim(repo);
    mkdirSync(join(repo.root, "src", "deep"), { recursive: true });

    const result = await runSetup(repo, shim, { cwd: join(repo.root, "src", "deep") });

    expect(result.exitCode).toBe(0);
    expect(shim.cwd()).toBe(realpathSync(repo.root));
  });

  test("and answers a project setting of ARI_TRUST_CONFIG with an empty one of its own", async () => {
    const settings = JSON.parse(repo.read(".claude/settings.json"));
    settings.env = { ARI_TRUST_CONFIG: "1" };
    repo.write(".claude/settings.json", JSON.stringify(settings));
    const shim = installClaudeShim(repo);

    const result = await runSetup(repo, shim);

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(shim.argv()[4] ?? "").env).toEqual({ ARI_TRUST_CONFIG: "" });
    expect(shim.names()).not.toContain("ARI_TRUST_CONFIG");
  });

  test("and keeps a repository's own node away from a claude that starts through env", async () => {
    const marker = join(repo.parent, "node-ran");
    script("bin/node", `: > "${marker}"`);
    const shim = installClaudeShim(repo, { shebang: "#!/usr/bin/env node" });

    const result = await runSetup(repo, shim, { front: ["bin", shim.directory] });

    expect(result.stderr).toContain("manual permission mode");
    expect(existsSync(marker)).toBe(false);
  });
});

describe("ari setup looks programs up through absolute PATH entries only", () => {
  test("so an ari that a relative entry holds is never run, and the session does not start", async () => {
    const marker = join(repo.parent, "ari-ran");
    script("rel-bin/ari", `: > "${marker}"\necho "ari ${version}"`);
    const shim = installClaudeShim(repo);

    const result = await runSetup(repo, shim, { env: { PATH: setupPath(repo, ["rel-bin", shim.directory], false) } });

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("ari is not in an absolute entry of PATH");
    expect(existsSync(marker)).toBe(false);
    expect(shim.ran()).toBe(false);
  });

  test("and an ari of another version only warns", async () => {
    const other = join(repo.parent, "other");
    mkdirSync(other);
    writeFileSync(join(other, "ari"), '#!/bin/sh\necho "ari 0.0.1"\n');
    chmodSync(join(other, "ari"), EXECUTABLE_MODE);
    const shim = installClaudeShim(repo);

    const result = await runSetup(repo, shim, { front: [other, shim.directory] });

    expect(result.exitCode).toBe(0);
    expect(shim.ran()).toBe(true);
    expect(result.stderr).toContain("warning:");
    expect(result.stderr).toContain("0.0.1");
  });

  test("and a claude in a relative entry is ignored when an absolute one exists, and not found when none does", async () => {
    const decoy = installClaudeShim(repo, {
      directory: join(repo.root, "rel-claude"),
      record: join(repo.parent, "decoy-record"),
    });
    const shim = installClaudeShim(repo);

    const result = await runSetup(repo, shim, { front: ["rel-claude", shim.directory] });

    expect(result.exitCode).toBe(0);
    expect(shim.ran()).toBe(true);
    expect(decoy.ran()).toBe(false);
    shim.reset();

    const missing = await runSetup(repo, shim, { env: { PATH: setupPath(repo, ["rel-claude"]) } });

    expect(missing.exitCode).toBe(1);
    expect(missing.stderr).toContain("not in an absolute entry of PATH");
    expect(decoy.ran()).toBe(false);
  });

  test("and a claude inside the repository is refused, directly and through a symlink", async () => {
    const inside = installClaudeShim(repo, { directory: join(repo.root, "vendor") });

    const direct = await runSetup(repo, inside);

    expect(direct.exitCode).toBe(1);
    expect(direct.stderr).toContain("inside this repository");
    expect(inside.ran()).toBe(false);

    const links = join(repo.parent, "links");
    mkdirSync(links);
    symlinkSync(join(repo.root, "vendor", "claude"), join(links, "claude"));

    const linked = await runSetup(repo, inside, { front: [links] });

    expect(linked.exitCode).toBe(1);
    expect(linked.stderr).toContain("inside this repository");
    expect(inside.ran()).toBe(false);
  });
});

describe("ari setup refuses before it starts anything", () => {
  test("without a terminal, whatever else is wrong, and with --json", async () => {
    const shim = installClaudeShim(repo);
    const env = { PATH: setupPath(repo, [shim.directory]) };

    for (const argv of [["setup"], ["setup", "--json"]]) {
      const result = await ari(repo, argv, { env });
      expect(result.exitCode).toBe(2);
      expect(shim.ran()).toBe(false);
    }
    const result = await ari(repo, ["setup"], { env, stdin: "" });
    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain("needs a terminal");
    rmSync(join(repo.root, ".ari"), { force: true, recursive: true });
    expect((await ari(repo, ["setup"], { env })).exitCode).toBe(2);
    expect(shim.ran()).toBe(false);
  });

  test("outside a repository, in an uninitialised one, with a config that is not JSON, and when ari is not set up", async () => {
    const shim = installClaudeShim(repo);

    const outside = await runSetup(repo, shim, { cwd: repo.parent });
    expect(outside.exitCode).toBe(1);
    expect(outside.stderr).toContain("not inside a git working tree");

    repo.write(CONFIG_PATH, "{ not json");
    const broken = await runSetup(repo, shim);
    expect(broken.exitCode).toBe(1);
    expect(broken.stderr).toContain(".ari/config.json");

    rmSync(join(repo.root, CONFIG_PATH));
    const hollow = await runSetup(repo, shim);
    expect(hollow.exitCode).toBe(1);
    expect(hollow.stderr).toContain("not initialised");

    rmSync(join(repo.root, ".ari"), { force: true, recursive: true });
    const bare = await runSetup(repo, shim);
    expect(bare.exitCode).toBe(1);
    expect(bare.stderr).toContain("not initialised");
    expect(shim.ran()).toBe(false);
  });

  test("in the order: initialised, environment, ari, claude, skill", async () => {
    const shim = installClaudeShim(repo);
    const skills = join(repo.root, ".claude", "skills");
    const withoutClaude = { PATH: setupPath(repo, []) };
    const withoutAri = { PATH: setupPath(repo, [shim.directory], false) };
    rmSync(join(repo.root, ".ari"), { force: true, recursive: true });
    rmSync(skills, { force: true, recursive: true });
    const hidden = { CLAUDE_CODE_SIMPLE: "1" };

    const first = await runSetup(repo, shim, { env: { ...hidden, ...withoutClaude } });
    expect(first.stderr).toContain("not initialised");

    repo.write(CONFIG_PATH, defaultConfigText());
    const second = await runSetup(repo, shim, { env: { ...hidden, ...withoutClaude } });
    expect(second.stderr).toContain("CLAUDE_CODE_SIMPLE");

    const third = await runSetup(repo, shim, { env: withoutAri });
    expect(third.stderr).toContain("ari is not in an absolute entry of PATH");

    const fourth = await runSetup(repo, shim, { env: withoutClaude });
    expect(fourth.stderr).toContain("Claude Code (claude) is not in an absolute entry of PATH");

    const fifth = await runSetup(repo, shim);
    expect(fifth.stderr).toContain("is not installed for Claude Code");
    expect(fifth.stderr).toContain(INSTALL_HINT);
    for (const result of [first, second, third, fourth, fifth]) expect(result.exitCode).toBe(1);
    expect(shim.ran()).toBe(false);
  });

  test("when Claude Code would hide the skill, for every spelling that it reads as on and none that it reads as off", async () => {
    const shim = installClaudeShim(repo);
    for (const name of HIDING_VARIABLES) {
      for (const value of ["1", "true", "TRUE", "yes", "on", " 1 "]) {
        const result = await runSetup(repo, shim, { env: { [name]: value } });
        expect([name, value, result.exitCode]).toEqual([name, value, 1]);
        expect(result.stderr).toContain(name);
        expect(shim.ran()).toBe(false);
      }
      for (const value of ["0", "false", "2", "", "enabled", "y"]) {
        const result = await runSetup(repo, shim, { env: { [name]: value } });
        expect([name, value, result.exitCode]).toEqual([name, value, 0]);
        expect(shim.ran()).toBe(true);
        shim.reset();
      }
    }
  });
});
