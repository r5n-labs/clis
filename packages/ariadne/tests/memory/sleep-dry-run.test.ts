import { beforeEach, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { addNote } from "../../src/services/workflow";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { clock } from "../helpers/tasks";
import {
  activeTask,
  addEntries,
  ari,
  ariJson,
  basicTask,
  configure,
  doneTask,
  entry,
  finishActive,
  ledgerIds,
  memoryTree,
  recordContextIds,
  seedProposalFixture,
  writeProposal,
} from "./helpers";

type Change = { id: string; change: string; reason: string; supersededBy: string | null; diff: string[] };
type Preview = { dryRun: true; changes: Change[]; archived: unknown[]; pruned: unknown[]; created?: unknown[] };

const ESC = "\u001b";
const RLO = "\u202e";
const MERGED = "bun-installs-are-fast-and-quick";

const repo = perTestRepo(() => seededRepo({ "src/app.txt": "v1\n" }));

describe("ari memory --sleep --dry-run", () => {
  test("shows the archived entries with a diff, writes nothing, and matches what the real pass then does", async () => {
    configure(repo, { decayAfterTasks: 1 });
    addEntries(
      repo,
      entry({ created: "2026-01-01", id: "build-a", text: "The build uses Bun 1.4." }),
      entry({ created: "2026-02-01", id: "build-b", text: "the  build uses bun 1.4." }),
      entry({ created: "2026-01-01", id: "old-fact", text: "Credited only by a journal that sleep has not read." }),
    );
    const task = await doneTask(repo, "Ship it", "src/done.txt", ["build-a"]);
    await recordContextIds(repo, task, ["old-fact"]);
    const before = memoryTree(repo);

    const preview = ariJson<Preview>(repo, "memory", "--sleep", "--dry-run");

    expect(preview.exitCode).toBe(0);
    expect(memoryTree(repo)).toEqual(before);
    expect(existsSync(join(repo.root, ".git", "ari", "sleep"))).toBe(false);
    expect(preview.data.dryRun).toBe(true);
    expect(preview.data.changes).toEqual([
      {
        change: "archived",
        diff: ['-status: "active"', '+status: "archived"', "-supersededBy: null", '+supersededBy: "build-a"'],
        id: "build-b",
        reason: "duplicate",
        supersededBy: "build-a",
      },
    ]);

    const real = ariJson<Omit<Preview, "dryRun" | "changes"> & { ledger: string }>(repo, "memory", "--sleep");

    expect(real.data.archived).toEqual(preview.data.archived);
    expect(real.data.pruned).toEqual(preview.data.pruned);
    expect(real.data.pruned).toEqual([{ events: expect.any(Number), task }]);
  });

  test("prints the notice and the diff as text", () => {
    addEntries(
      repo,
      entry({ created: "2026-01-01", id: "build-a", text: "The build uses Bun 1.4." }),
      entry({ created: "2026-02-01", id: "build-b", text: "the  build uses bun 1.4." }),
    );

    const run = ari(repo, "memory", "--sleep", "--dry-run");

    expect(run.stdout).toContain("Dry run: nothing was written");
    expect(run.stdout).toContain("archived build-b (duplicate by build-a)");
    expect(run.stdout).toContain('  +status: "archived"');
    expect(run.stdout).not.toContain("Ledger entry");
  });

  test("escapes the control characters of a stored note in the text", async () => {
    await activeTask(repo, basicTask("Take notes"));
    await addNote(repo.root, `Keep ${ESC}[2Kwiped ${RLO}reversed`, { clock });
    repo.write("src/done.txt", "done\n");
    await finishActive(repo);

    for (const flags of [["--dry-run"], ["--if-due"]]) {
      const run = ari(repo, "memory", "--sleep", ...flags);

      expect(run.exitCode, flags.join(" ")).toBe(0);
      expect(run.stdout).toContain("note 0: Keep \\u001b[2Kwiped \\u202ereversed");
      expect(run.stdout).not.toContain(ESC);
      expect(run.stdout).not.toContain(RLO);
    }
  });
});

describe("ari memory --sleep --apply --dry-run", () => {
  let task: string;
  let file: string;

  beforeEach(async () => {
    task = await seedProposalFixture(repo);
    file = writeProposal(repo, {
      archive: ["fact-c"],
      merges: [{ entry: { kind: "pattern", text: "Bun installs are fast and quick." }, replace: ["fact-a", "fact-b"] }],
      promotions: [{ entry: { kind: "gotcha", scope: ["src/**"], text: "Notes need a task." }, notes: [1], task }],
    });
  });

  test("lists created, replaced and archived entries with their diffs, writes nothing, and predicts the real ids", () => {
    const before = memoryTree(repo);

    const preview = ariJson<Preview>(repo, "memory", "--sleep", "--apply", file, "--dry-run");

    expect(preview.exitCode).toBe(0);
    expect(memoryTree(repo)).toEqual(before);
    expect(ledgerIds(repo)).toEqual([]);
    const changes = preview.data.changes.map(({ change, id, reason, supersededBy }) => [
      change,
      id,
      reason,
      supersededBy,
    ]);
    expect(changes).toEqual([
      ["created", MERGED, "merge", null],
      ["created", "notes-need-a-task", "promotion", null],
      ["replaced", "fact-a", "merge", MERGED],
      ["replaced", "fact-b", "merge", MERGED],
      ["archived", "fact-c", "proposal", null],
    ]);
    const created = preview.data.changes[0];
    expect(created?.diff).toContain("+Bun installs are fast and quick.");
    expect(created?.diff).toContain('+kind: "pattern"');
    expect(preview.data.changes[2]?.diff).toEqual([
      '-status: "active"',
      '+status: "archived"',
      "-supersededBy: null",
      `+supersededBy: "${MERGED}"`,
    ]);

    const real = ariJson<{ created: unknown[]; archived: unknown[]; promoted: unknown[] }>(
      repo,
      "memory",
      "--sleep",
      "--apply",
      file,
    );

    expect(real.data.created).toEqual(preview.data.created ?? []);
    expect(real.data.archived).toEqual(preview.data.archived);
  });

  test("still refuses an invalid proposal and one that fails the rehearsal", async () => {
    await doneTask(repo, "Use the fact", "src/one.txt", ["fact-c"]);
    const before = memoryTree(repo);

    const invalid = ari(
      repo,
      "memory",
      "--sleep",
      "--apply",
      writeProposal(repo, { archive: ["missing"] }, "bad.json"),
      "--dry-run",
    );
    expect(invalid.exitCode).toBe(1);
    expect(invalid.stderr).toContain('archive[0] names the unknown entry "missing"');

    const unsafe = ari(repo, "memory", "--sleep", "--apply", file, "--dry-run");
    expect(unsafe.exitCode).toBe(1);
    expect(unsafe.stderr).toContain('"fact-c" would no longer be active');
    expect(memoryTree(repo)).toEqual(before);
  });
});
