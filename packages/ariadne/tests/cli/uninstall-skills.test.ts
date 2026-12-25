import { beforeEach, describe, expect, test } from "bun:test";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { legacyHome, writeLegacy } from "../helpers/ari-0.7";
import { type AriResult, ari } from "../helpers/cli";
import { createRepo, perTestRepo } from "../helpers/git-repo";
import { installationPath, prepareInstallation, SETUP } from "../helpers/installation";
import { ariAtHome } from "../helpers/user-scope";

type Row = {
  agent: string | null;
  kind: string;
  scope: string;
  file: string | null;
  action: string;
  detail: string | null;
  reason: string | null;
};
type Report = { ok: boolean; dryRun: boolean; targets: Row[] };
type Doctor = { checks: { name: string; status: string; detail: string; hint: string | null }[] };

const SHARED_SKILLS = [
  "ariadne",
  "ariadne-design",
  "ariadne-contract",
  "ariadne-implement",
  "ariadne-review",
  "ariadne-memory",
];
const CLAUDE_SKILLS = [...SHARED_SKILLS, "ariadne-setup"];
const DIRECTORY_KEPT = "the directory stays: it holds other files or is reached through a link";
const BEHIND_LINK = "it is reached through a link into another agent's skills or out of the scope, so ari leaves it";

const repo = perTestRepo(() => createRepo({ initialise: false }));

beforeEach(async () => {
  await prepareInstallation(repo);
  const installed = await ari(repo, ["install", ...SETUP], { env: { PATH: installationPath(repo) } });
  if (installed.exitCode !== 0) throw new Error(`ari install failed: ${installed.stderr}`);
  writeLegacy(repo, "project");
});

async function uninstall(args: readonly string[]): Promise<{ result: AriResult; report: Report }> {
  const result = await ariAtHome(repo, ["uninstall", ...args, "--json"]);
  if (result.stdout.length === 0) throw new Error(`ari uninstall printed nothing: ${result.stderr}`);
  return { report: JSON.parse(result.stdout) as Report, result };
}

async function previewThenRun(args: readonly string[]): Promise<Report> {
  const preview = await uninstall([...args, "--dry-run"]);
  const real = await uninstall([...args, "--yes"]);
  expect(real.result.exitCode, real.result.stderr).toBe(0);
  expect(preview.report.targets).toEqual(real.report.targets);
  return real.report;
}

function summary(rows: readonly Row[]): string[] {
  return rows.map((row) => `${row.kind}:${row.agent ?? "-"} ${row.file ?? "-"} ${row.action}`);
}

function skillRows(agent: string, directory: string, names: readonly string[], action = "removed"): string[] {
  return names.map((name) => `skill:${agent} ${directory}/${name} ${action}`);
}

function at(path: string): string {
  return join(repo.root, path);
}

function moveAndLink(from: string, to: string, link: string): void {
  mkdirSync(dirname(to), { recursive: true });
  renameSync(at(from), to);
  symlinkSync(link, at(from));
}

function snapshot(directory: string): Record<string, string> {
  return Object.fromEntries(
    readdirSync(directory, { recursive: true })
      .map(String)
      .filter((path) => lstatSync(join(directory, path)).isFile())
      .sort()
      .map((path) => [path, readFileSync(join(directory, path), "utf8")]),
  );
}

describe("ari uninstall gives each ari 0.7 skill its own row", () => {
  test("names the directory that goes, and SKILL.md with the detail when the directory keeps other files", async () => {
    writeFileSync(at(".claude/skills/ariadne/my-notes.md"), "mine\n");

    const report = await previewThenRun(["--agent", "claude", "--skills"]);

    expect(summary(report.targets)).toEqual([
      "skill:claude .claude/skills/ariadne/SKILL.md removed",
      ...skillRows("claude", ".claude/skills", CLAUDE_SKILLS.slice(1)),
    ]);
    expect(report.targets.map((row) => row.detail)).toEqual([
      DIRECTORY_KEPT,
      ...CLAUDE_SKILLS.slice(1).map(() => null),
    ]);
    expect(readdirSync(at(".claude/skills"))).toEqual(["ariadne"]);
    expect(readdirSync(at(".claude/skills/ariadne"))).toEqual(["my-notes.md"]);
  });

  test("a bare uninstall lists every skill of every agent, and an agent with nothing left keeps one unchanged row", async () => {
    const report = await previewThenRun(["--skills"]);

    expect(summary(report.targets)).toEqual([
      ...skillRows("cursor", ".cursor/skills", SHARED_SKILLS),
      ...skillRows("gemini", ".gemini/skills", SHARED_SKILLS),
      ...skillRows("codex", ".agents/skills", SHARED_SKILLS),
      ...skillRows("claude", ".claude/skills", CLAUDE_SKILLS),
    ]);
    const again = await uninstall(["--agent", "claude", "--skills", "--yes"]);
    expect(summary(again.report.targets)).toEqual(["skill:claude .claude/skills unchanged"]);
  });

  test("a skill directory without ari's marker stays and gets no row", async () => {
    const foreign = "---\nname: ariadne-review\n---\nThe team's own review skill.\n";
    writeFileSync(at(".claude/skills/ariadne-review/SKILL.md"), foreign);

    const report = await previewThenRun(["--agent", "claude", "--skills"]);

    expect(summary(report.targets)).toEqual(
      skillRows(
        "claude",
        ".claude/skills",
        CLAUDE_SKILLS.filter((name) => name !== "ariadne-review"),
      ),
    );
    expect(readFileSync(at(".claude/skills/ariadne-review/SKILL.md"), "utf8")).toBe(foreign);
  });
});

describe("ari uninstall removes a skill only where it sits", () => {
  test("skips skills reached through a link into another agent's skills, while that agent still removes its own", async () => {
    rmSync(at(".agents/skills"), { recursive: true });
    symlinkSync("../.claude/skills", at(".agents/skills"));
    const before = snapshot(at(".claude/skills"));

    const codex = await previewThenRun(["--agent", "codex", "--skills"]);

    expect(summary(codex.targets)).toEqual(skillRows("codex", ".agents/skills", SHARED_SKILLS, "skipped"));
    expect(codex.targets.every((row) => row.reason === BEHIND_LINK)).toBe(true);
    expect(snapshot(at(".claude/skills"))).toEqual(before);

    const claude = await previewThenRun(["--agent", "claude", "--skills"]);

    expect(summary(claude.targets)).toEqual(skillRows("claude", ".claude/skills", CLAUDE_SKILLS));
    expect(existsSync(at(".claude/skills"))).toBe(false);
    expect(lstatSync(at(".agents/skills")).isSymbolicLink()).toBe(true);

    const doctor = JSON.parse((await ari(repo, ["doctor", "--json"])).stdout) as Doctor;
    const receipts = doctor.checks.find((check) => check.name === "receipts");
    expect(receipts?.status).toBe("warn");
    expect(receipts?.hint ?? "").toContain("--skills --agent codex");
    expect(summary((await uninstall(["--agent", "codex", "--skills", "--yes"])).report.targets)).toEqual([
      "skill:codex .agents/skills unchanged",
    ]);
    const after = JSON.parse((await ari(repo, ["doctor", "--json"])).stdout) as Doctor;
    expect(after.checks.find((check) => check.name === "receipts")?.status).toBe("ok");
  });

  test("a bare uninstall drops the receipts of the skills it skipped once the agent that owns them removed the files", async () => {
    rmSync(at(".agents/skills"), { recursive: true });
    symlinkSync("../.claude/skills", at(".agents/skills"));

    const report = await previewThenRun(["--skills"]);

    expect(summary(report.targets)).toEqual([
      ...skillRows("cursor", ".cursor/skills", SHARED_SKILLS),
      ...skillRows("gemini", ".gemini/skills", SHARED_SKILLS),
      ...skillRows("codex", ".agents/skills", SHARED_SKILLS, "skipped"),
      ...skillRows("claude", ".claude/skills", CLAUDE_SKILLS),
    ]);
    expect(existsSync(at(".claude/skills"))).toBe(false);
    const doctor = JSON.parse((await ari(repo, ["doctor", "--json"])).stdout) as Doctor;
    expect(doctor.checks.find((check) => check.name === "receipts")).toMatchObject({ hint: null, status: "ok" });
  });

  test("reports the same rows in a dry run and a real run when the link points the other way", async () => {
    const setup = readFileSync(at(".claude/skills/ariadne-setup/SKILL.md"), "utf8");
    rmSync(at(".claude/skills"), { recursive: true });
    symlinkSync("../.agents/skills", at(".claude/skills"));
    mkdirSync(at(".agents/skills/ariadne-setup"));
    writeFileSync(at(".agents/skills/ariadne-setup/SKILL.md"), setup);

    const report = await previewThenRun(["--skills"]);

    expect(summary(report.targets)).toEqual([
      ...skillRows("cursor", ".cursor/skills", SHARED_SKILLS),
      ...skillRows("gemini", ".gemini/skills", SHARED_SKILLS),
      ...skillRows("codex", ".agents/skills", SHARED_SKILLS),
      ...skillRows("claude", ".claude/skills", CLAUDE_SKILLS, "skipped"),
    ]);
    expect(readdirSync(at(".agents/skills"))).toEqual(["ariadne-setup"]);
    expect(readFileSync(at(".claude/skills/ariadne-setup/SKILL.md"), "utf8")).toBe(setup);
    const doctor = JSON.parse((await ari(repo, ["doctor", "--json"])).stdout) as Doctor;
    expect(doctor.checks.find((check) => check.name === "receipts")?.status).toBe("ok");
  });

  test("leaves skills that two agents reach only through links to one directory, because they are neither's alone", async () => {
    const shared = at("shared/skills");
    moveAndLink(".claude/skills", shared, "../shared/skills");
    rmSync(at(".agents/skills"), { recursive: true });
    symlinkSync("../shared/skills", at(".agents/skills"));
    const before = snapshot(shared);

    const report = await previewThenRun(["--agent", "claude,codex", "--skills"]);

    expect(summary(report.targets)).toEqual([
      ...skillRows("codex", ".agents/skills", SHARED_SKILLS, "skipped"),
      ...skillRows("claude", ".claude/skills", CLAUDE_SKILLS, "skipped"),
    ]);
    expect(snapshot(shared)).toEqual(before);
  });

  test("leaves a skill whose directory two agents link to one directory, and removes the rest of both", async () => {
    const shared = at("shared/ariadne");
    moveAndLink(".claude/skills/ariadne", shared, "../../shared/ariadne");
    rmSync(at(".agents/skills/ariadne"), { recursive: true });
    symlinkSync("../../shared/ariadne", at(".agents/skills/ariadne"));
    const before = snapshot(shared);

    const report = await previewThenRun(["--agent", "codex,claude", "--skills"]);

    expect(summary(report.targets)).toEqual([
      "skill:codex .agents/skills/ariadne skipped",
      ...skillRows("codex", ".agents/skills", SHARED_SKILLS.slice(1)),
      "skill:claude .claude/skills/ariadne skipped",
      ...skillRows("claude", ".claude/skills", CLAUDE_SKILLS.slice(1)),
    ]);
    expect(snapshot(shared)).toEqual(before);
  });

  test("unlinks a SKILL.md that links to another agent's skill, also after that agent removed the skill", async () => {
    const linked = at(".claude/skills/ariadne/SKILL.md");
    rmSync(linked);
    symlinkSync("../../../.agents/skills/ariadne/SKILL.md", linked);

    const report = await previewThenRun(["--agent", "codex,claude", "--skills"]);

    expect(summary(report.targets)).toEqual([
      ...skillRows("codex", ".agents/skills", SHARED_SKILLS),
      ...skillRows("claude", ".claude/skills", CLAUDE_SKILLS),
    ]);
    expect(existsSync(at(".claude/skills"))).toBe(false);
    expect(existsSync(at(".agents/skills"))).toBe(false);
  });

  test("skips skills reached through a link out of the repository and changes nothing behind it", async () => {
    const outside = join(repo.parent, "outside-skills");
    moveAndLink(".cursor/skills", outside, outside);
    const before = snapshot(outside);

    const report = await previewThenRun(["--agent", "cursor", "--skills"]);

    expect(summary(report.targets)).toEqual(skillRows("cursor", ".cursor/skills", SHARED_SKILLS, "skipped"));
    expect(report.targets.every((row) => row.reason === BEHIND_LINK)).toBe(true);
    expect(snapshot(outside)).toEqual(before);
  });

  test("unlinks a SKILL.md that is itself a link, and its target keeps every byte, even with an original to restore", async () => {
    const target = join(repo.parent, "shared-skills", "ariadne", "SKILL.md");
    const linked = at(".claude/skills/ariadne/SKILL.md");
    const text = readFileSync(linked, "utf8");
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, text);
    rmSync(linked);
    symlinkSync(target, linked);
    const receipts = at(".git/ari/skills.json");
    const stored = JSON.parse(readFileSync(receipts, "utf8")) as Record<
      string,
      { installed: string; original: string | null }
    >;
    stored[".claude/skills/ariadne/SKILL.md"] = { installed: text, original: "The team's skill before ari.\n" };
    writeFileSync(receipts, `${JSON.stringify(stored)}\n`);

    const report = await previewThenRun(["--agent", "claude", "--skills"]);

    expect(summary(report.targets)).toEqual(skillRows("claude", ".claude/skills", CLAUDE_SKILLS));
    expect(existsSync(at(".claude/skills"))).toBe(false);
    expect(readFileSync(target, "utf8")).toBe(text);
  });

  test("removes ari's SKILL.md from a directory reached through a link inside the scope, and leaves the directory", async () => {
    const real = at("dotfiles/gemini-skills");
    moveAndLink(".gemini/skills", real, "../dotfiles/gemini-skills");

    const report = await previewThenRun(["--agent", "gemini", "--skills"]);

    expect(summary(report.targets)).toEqual(
      SHARED_SKILLS.map((name) => `skill:gemini .gemini/skills/${name}/SKILL.md removed`),
    );
    expect(report.targets.every((row) => row.detail === DIRECTORY_KEPT)).toBe(true);
    expect(readdirSync(real).sort()).toEqual([...SHARED_SKILLS].sort());
    expect(SHARED_SKILLS.some((name) => existsSync(join(real, name, "SKILL.md")))).toBe(false);
    expect(lstatSync(at(".gemini/skills")).isSymbolicLink()).toBe(true);
  });
});

describe("ari uninstall --scope user", () => {
  test("gives each skill in the home directory its own row and skips one reached through a link out of it", async () => {
    writeLegacy(repo, "user");
    const home = legacyHome(repo);
    const outside = join(repo.parent, "elsewhere", "cursor-skills");
    moveAndLink(join("..", "home", ".cursor/skills"), outside, outside);

    const report = await previewThenRun(["--scope", "user", "--skills"]);

    expect(summary(report.targets)).toEqual([
      ...skillRows("cursor", "~/.cursor/skills", SHARED_SKILLS, "skipped"),
      ...skillRows("gemini", "~/.gemini/skills", SHARED_SKILLS),
      ...skillRows("codex", "~/.agents/skills", SHARED_SKILLS),
      ...skillRows("claude", "~/.claude/skills", CLAUDE_SKILLS),
    ]);
    expect(existsSync(join(home, ".claude/skills"))).toBe(false);
    expect(readdirSync(outside).sort()).toEqual([...SHARED_SKILLS].sort());
  });
});
