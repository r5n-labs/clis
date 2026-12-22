import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { ari, startedTask } from "../helpers/cli";
import { createRepo, type TestRepo } from "../helpers/git-repo";
import { installer, prepareInstallation, SETUP } from "../helpers/installation";
import { addEntries, configure, entry, writeProposal } from "../memory/helpers";

type Row = {
  kind: string;
  agent: string | null;
  scope: string;
  file: string | null;
  action: string;
  undo: string | null;
};
type Report = { ok: boolean; upToDate: boolean; dryRun: boolean; targets: Row[]; resume: string[] };

let repo: TestRepo;

const { install, installJson } = installer<Report>(() => repo);

beforeEach(async () => {
  repo = await createRepo({ initialise: false });
  await prepareInstallation(repo);
});

afterEach(() => {
  repo.dispose();
});

async function startTask(title: string): Promise<string> {
  expect((await ari(repo, ["install"])).exitCode).toBe(0);
  return startedTask(repo, {
    checks: { works: { run: "true" } },
    criteria: [{ checks: ["works"], id: "AC-1", text: "The change works" }],
    scope: ["src/**"],
    title,
  });
}

describe("the ari install summary", () => {
  test("gives every installed row the command that undoes it, and none to config rows", async () => {
    const { report } = await installJson(SETUP);

    expect(report.targets.map((row) => [row.kind, row.agent, row.undo])).toEqual([
      ["config", null, null],
      ["config", null, null],
      ["hooks", "claude", "ari uninstall --agent claude --hooks"],
      ["memory", "claude", null],
      ["hooks", "codex", "ari uninstall --agent codex --hooks"],
      ["git", null, "ari uninstall --git-hooks"],
      ["git", null, "ari uninstall --git-hooks"],
    ]);
  });

  test("keeps the project scope on every row, and gives no undo to a row that was not written", async () => {
    const { report: dryRun } = await installJson([...SETUP, "--dry-run"]);
    expect(dryRun.dryRun).toBe(true);
    expect(dryRun.targets.every((row) => row.undo === null)).toBe(true);
    expect(dryRun.resume).toEqual([]);

    const { report } = await installJson(SETUP);
    expect(new Set(report.targets.map((row) => row.scope))).toEqual(new Set(["project"]));
  });

  test("prints the undo block and the way back to the tasks, and says what stays", async () => {
    const result = await install(SETUP);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("\nTo undo\n");
    expect(result.stdout).toContain("  ari uninstall                               everything ari installed");
    expect(result.stdout).toContain("  ari uninstall --agent claude --hooks        claude hooks");
    expect(result.stdout).toContain("  ari uninstall --git-hooks                   git hooks");
    expect(result.stdout).toContain("Kept: .ari/ data, the AGENTS.md block, routing and trust");
    expect(result.stdout).toContain("\nTo get back to your tasks\n");
    expect(result.stdout).toContain("  ari next");
    expect(result.stdout).not.toContain("…");
  });

  test("offers only ari next while there is no task", async () => {
    const { report } = await installJson(SETUP);

    expect(report.resume).toEqual(["ari next"]);
  });

  test("offers ari task and ari context while a task is active here", async () => {
    await startTask("First task");

    const { report } = await installJson(["--agent", "claude,codex", "--yes"]);

    expect(report.resume).toEqual(["ari next", "ari task", "ari context"]);
  });

  test("offers ari task <id> --start for a task that is active but that no worktree holds", async () => {
    const id = await startTask("Orphaned task");
    rmSync(join(repo.root, ".git/ari/active.json"));

    const { report } = await installJson(["--agent", "claude,codex", "--yes"]);

    expect(report.resume).toEqual(["ari next", "ari task", `ari task ${id} --start`]);
  });

  test("offers ari memory --sleep once the memory is over its budget, and --undo once a pass can be undone", async () => {
    expect((await ari(repo, ["install"])).exitCode).toBe(0);
    configure(repo, { maxBytes: 30, maxEntryBytes: 30 });
    addEntries(
      repo,
      entry({ id: "fact-a", text: "Bun installs are fast." }),
      entry({ id: "fact-b", text: "Bun installs are quick." }),
    );

    const { report: due } = await installJson(["--agent", "claude,codex", "--yes"]);
    expect(due.resume).toEqual(["ari next", "ari memory --sleep"]);

    const proposal = writeProposal(repo, { archive: ["fact-b"] });
    expect((await ari(repo, ["memory", "--sleep", "--apply", proposal])).exitCode).toBe(0);
    const { report: undoable } = await installJson(["--agent", "claude,codex", "--yes"]);

    expect(undoable.resume).toEqual(["ari next", "ari memory --sleep --undo"]);
  });

  test("offers no ari memory --sleep --undo for a note that superseded an entry, and still does for an apply", async () => {
    expect((await ari(repo, ["install"])).exitCode).toBe(0);
    addEntries(repo, entry({ id: "fact-a", text: "Bun installs are fast." }));
    const note = await ari(repo, [
      "note",
      "--global",
      "--supersedes",
      "fact-a",
      "Installs take seconds with Bun 1.4.",
      "--json",
    ]);
    expect(note.exitCode, note.stderr).toBe(0);

    const { report: superseded } = await installJson(["--agent", "claude,codex", "--yes"]);
    expect(superseded.resume).toEqual(["ari next"]);

    const created = (JSON.parse(note.stdout) as { entry: { id: string } }).entry.id;
    const proposal = writeProposal(repo, { archive: [created] });
    expect((await ari(repo, ["memory", "--sleep", "--apply", proposal])).exitCode).toBe(0);
    const { report: applied } = await installJson(["--agent", "claude,codex", "--yes"]);

    expect(applied.resume).toEqual(["ari next", "ari memory --sleep --undo"]);
  });
});
