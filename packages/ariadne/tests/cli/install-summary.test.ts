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
  expect((await ari(repo, ["init"])).exitCode).toBe(0);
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
      ["hooks", "claude", "ari hooks uninstall --agent claude"],
      ["hooks", "codex", "ari hooks uninstall --agent codex"],
      ["mcp", "claude", "ari mcp uninstall --agent claude"],
      ["mcp", "codex", "ari mcp uninstall --agent codex"],
      ["skill", "claude", "ari skills uninstall --agent claude"],
      ["skill", "codex", "ari skills uninstall --agent codex"],
      ["git", null, "ari hooks uninstall --agent git"],
      ["git", null, "ari hooks uninstall --agent git"],
    ]);
  });

  test("names a user-scope target's undo with its scope, and gives none to one that was skipped or not written", async () => {
    const { report } = await installJson([...SETUP, "--mcp", "--scope", "user"]);

    expect(report.targets.filter((row) => row.scope === "user").map((row) => [row.action, row.undo])).toEqual([
      ["skipped", null],
      ["created", "ari mcp uninstall --agent codex --scope user"],
    ]);
    const { report: dryRun } = await installJson([...SETUP, "--dry-run"]);
    expect(dryRun.dryRun).toBe(true);
    expect(dryRun.targets.every((row) => row.undo === null)).toBe(true);
    expect(dryRun.resume).toEqual([]);
  });

  test("prints the undo block and the way back to the tasks, and says what stays", async () => {
    const result = await install(SETUP);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("\nTo undo\n");
    expect(result.stdout).toContain("  ari uninstall                               everything ari installed");
    expect(result.stdout).toContain("  ari hooks uninstall --agent claude          claude hooks");
    expect(result.stdout).toContain("  ari hooks uninstall --agent git             git hooks");
    expect(result.stdout).toContain("Kept: .ari/ data, the AGENTS.md block, routing and trust");
    expect(result.stdout).toContain("\nTo get back to your tasks\n");
    expect(result.stdout).toContain("  ari next");
    expect(result.stdout).not.toContain("…");
  });

  test("offers only ari next while there is no task", async () => {
    const { report } = await installJson(SETUP);

    expect(report.resume).toEqual(["ari next"]);
  });

  test("offers ari list and ari context while a task is active here", async () => {
    await startTask("First task");

    const { report } = await installJson(["--agent", "claude,codex", "--yes"]);

    expect(report.resume).toEqual(["ari next", "ari list", "ari context"]);
  });

  test("offers ari start for a task that is active but that no worktree holds", async () => {
    const id = await startTask("Orphaned task");
    rmSync(join(repo.root, ".git/ari/active.json"));

    const { report } = await installJson(["--agent", "claude,codex", "--yes"]);

    expect(report.resume).toEqual(["ari next", "ari list", `ari start ${id}`]);
  });

  test("offers ari sleep once the memory is over its budget, and ari sleep --undo once a pass can be undone", async () => {
    expect((await ari(repo, ["init"])).exitCode).toBe(0);
    configure(repo, { maxBytes: 30, maxEntryBytes: 30 });
    addEntries(
      repo,
      entry({ id: "fact-a", text: "Bun installs are fast." }),
      entry({ id: "fact-b", text: "Bun installs are quick." }),
    );

    const { report: due } = await installJson(["--agent", "claude,codex", "--yes"]);
    expect(due.resume).toEqual(["ari next", "ari sleep"]);

    const proposal = writeProposal(repo, { archive: ["fact-b"] });
    expect((await ari(repo, ["sleep", "--apply", proposal])).exitCode).toBe(0);
    const { report: undoable } = await installJson(["--agent", "claude,codex", "--yes"]);

    expect(undoable.resume).toEqual(["ari next", "ari sleep --undo"]);
  });
});
