import { describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { projectMemory, turnAutoMemoryOff, writeMemory, writeProposal } from "../helpers/claude-memory";
import { ari, ariJson, expectOk } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";

type Created = { id: string; tier: string };
type Applied = { ledger: string; created: Created[] };
type Undone = {
  undoes: string;
  removed: { id: string; tier: string; sha256: string }[];
  reopened: string[];
  ledger: string;
};
type Candidates = { pending: number; files: { name: string; status: string }[] };
type Failure = { error: { message: string; hint: string } };

const UNDO_HINT =
  "Nothing was changed. Undo the later sleep entry first with 'ari memory --sleep --undo', or restore the file from git";
const LOCAL_UNDO_HINT =
  "Nothing was changed. Run 'ari memory <id> --unarchive' on an archived local entry, or delete its file; for a committed entry undo the later sleep entry first with 'ari memory --sleep --undo', or restore the file from git";
const LOCAL_LOCK = "Another ari process is still changing the local knowledge";

const repo = perTestRepo(async () => {
  const created = await seededRepo({ "README.md": "# fixture\n" });
  turnAutoMemoryOff(created);
  await created.commitAll("settings");
  return created;
});

function memoryFiles() {
  return writeMemory(projectMemory(repo), {
    "a.md": { body: "Builds run on bun.", type: "project" },
    "b.md": { body: "The cache host is cache.example.internal.", type: "reference" },
    "c.md": "Stale index.\n",
  });
}

async function applyProposal(proposal: object, name = "proposal.json", cwd?: string): Promise<Applied> {
  const file = writeProposal(repo, { source: "claude", ...proposal }, name);
  return ariJson<Applied>(repo, ["memory", "--import", "--apply", file], { cwd });
}

async function importAll(shas: Record<"a.md" | "b.md" | "c.md", string>): Promise<Applied> {
  return applyProposal({
    entries: [
      { from: [shas["a.md"]], kind: "fact", local: false, text: "Builds run on bun." },
      { from: [shas["b.md"]], kind: "fact", local: true, text: "The cache host is cache.example.internal." },
    ],
    rejected: [shas["c.md"]],
  });
}

async function candidates(): Promise<Candidates> {
  return ariJson<Candidates>(repo, ["memory", "--import"]);
}

function tree(): string {
  const local = join(repo.root, ".git", "ari", "local");
  const files = (directory: string): string[] =>
    existsSync(directory)
      ? readdirSync(directory, { recursive: true })
          .map(String)
          .sort()
          .filter((name) => statSync(join(directory, name)).isFile())
          .map((name) => `${name}:${readFileSync(join(directory, name), "utf8")}`)
      : [];
  return JSON.stringify([files(local), files(join(repo.root, ".ari"))]);
}

async function refusedUndo(args: string[]): Promise<Failure["error"]> {
  const before = tree();
  const result = await ari(repo, ["memory", "--import", "--undo", ...args, "--json"]);
  expect(result.exitCode, result.stderr).toBe(1);
  expect(tree()).toBe(before);
  return (JSON.parse(result.stdout) as Failure).error;
}

describe("ari memory --import --undo", () => {
  test("removes what the newest import created, records the undo and reopens its files", async () => {
    const shas = memoryFiles();
    const applied = await importAll(shas);
    expect((await candidates()).pending).toBe(0);

    const undone = await ariJson<Undone>(repo, ["memory", "--import", "--undo"]);
    expect(undone.undoes).toBe(applied.ledger);
    expect(undone.removed.map((item) => [item.id, item.tier])).toEqual(
      applied.created.map((item) => [item.id, item.tier]),
    );
    expect(undone.reopened).toEqual([shas["a.md"], shas["b.md"], shas["c.md"]].sort());
    expect(
      JSON.parse(readFileSync(join(repo.root, ".git", "ari", "local", "imports", `${undone.ledger}.json`), "utf8")),
    ).toMatchObject({ kind: "undo", undoes: applied.ledger });
    expect(existsSync(join(repo.root, ".ari", "knowledge", "builds-run-on-bun.md"))).toBe(false);
    const after = await candidates();
    expect(after.pending).toBe(3);
    expect(after.files.map((file) => file.status)).toEqual(["new", "new", "new"]);
  });

  test("--undo <ledger-id> undoes the named import, and the text output names it", async () => {
    const shas = memoryFiles();
    const first = await applyProposal({ rejected: [shas["c.md"]] }, "first.json");
    const second = await applyProposal(
      { entries: [{ from: [shas["a.md"]], kind: "fact", local: false, text: "Builds run on bun." }] },
      "second.json",
    );

    const text = await expectOk(repo, ["memory", "--import", "--undo", first.ledger]);
    expect(text.stdout).toContain(`Undid import ${first.ledger}: removed 0 entries; 1 file(s) are pending again.`);
    const after = await candidates();
    expect(after.files.find((file) => file.name === "c.md")?.status).toBe("new");
    expect(after.files.find((file) => file.name === "a.md")?.status).toBe("imported");
    expect(second.created).toHaveLength(1);
  });

  test("refuses, all or nothing, when a created entry was edited, archived or merged by the sleep pass", async () => {
    const shas = memoryFiles();
    await applyProposal({
      entries: [
        { from: [shas["a.md"]], kind: "fact", local: false, text: "Builds run on bun." },
        { from: [shas["b.md"]], kind: "fact", local: true, text: "The cache host is cache.example.internal." },
        { from: [shas["c.md"]], kind: "fact", local: false, text: "The index is stale." },
      ],
    });
    const local = (await ariJson<{ entries: { id: string }[] }>(repo, ["memory"])).entries.find((item) =>
      item.id.startsWith("local:"),
    );
    await expectOk(repo, ["memory", local?.id ?? "", "--archive"]);
    repo.write(".ari/knowledge/builds-run-on-bun.md", `${repo.read(".ari/knowledge/builds-run-on-bun.md")}Edited.\n`);
    const sleepProposal = writeProposal(
      repo,
      {
        merges: [
          { entry: { kind: "fact", text: "The search index needs a rebuild." }, replace: ["the-index-is-stale"] },
        ],
      },
      "sleep.json",
    );
    await expectOk(repo, ["memory", "--sleep", "--apply", sleepProposal]);

    const error = await refusedUndo([]);
    expect(error.hint).toBe(LOCAL_UNDO_HINT);
    expect(error.message).toContain("3 problem(s)");
    expect(error.message).toContain(".ari/knowledge/builds-run-on-bun.md changed after the import created it");
    expect(error.message).toContain(".ari/knowledge/the-index-is-stale.md changed after the import created it");
    const path = join(
      realpathSync(repo.root),
      ".git",
      "ari",
      "local",
      "knowledge",
      `${local?.id.slice("local:".length)}.md`,
    );
    expect(error.message).toContain(`${local?.id} (${path}) changed after the import created it`);

    await expectOk(repo, ["memory", local?.id ?? "", "--unarchive"]);
    const committed = await refusedUndo([]);
    expect(committed.hint).toBe(UNDO_HINT);
    expect(committed.message).toContain("2 problem(s)");
    expect(committed.message).not.toContain(local?.id ?? "");
  });

  test("the undo, --archive and --unarchive of a local entry wait for the lock that ari note --local holds", async () => {
    const applied = await importAll(memoryFiles());
    const imported = applied.created.find((item) => item.tier === "local")?.id ?? "";
    await expectOk(repo, ["memory", imported, "--archive"]);
    const noted = await ariJson<{ entry: { id: string } }>(repo, [
      "note",
      "--local",
      "The deploy key lives in the vault.",
    ]);
    const before = tree();
    const lock = join(repo.root, ".git", "ari", "local", "locks", "local.lock");
    mkdirSync(dirname(lock), { recursive: true });
    writeFileSync(lock, `${process.pid}`);

    const waited = await Promise.all([
      ari(repo, ["memory", "--import", "--undo"]),
      ari(repo, ["memory", imported, "--unarchive"]),
      ari(repo, ["memory", noted.entry.id, "--archive"]),
    ]);
    rmSync(lock);

    for (const result of waited) {
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain(LOCAL_LOCK);
    }
    expect(tree()).toBe(before);
  });

  test("a committed entry missing here while the worktree that applied the import exists names that worktree", async () => {
    const shas = memoryFiles();
    const worktree = join(repo.parent, "linked");
    await repo.git("worktree", "add", "--quiet", "-b", "linked", worktree);
    const applied = await applyProposal(
      { entries: [{ from: [shas["a.md"]], kind: "fact", local: false, text: "Builds run on bun." }] },
      "linked.json",
      worktree,
    );

    const error = await refusedUndo([applied.ledger]);
    expect(error.message).toContain(`builds-run-on-bun was written in ${worktree}; run the undo there`);
    const there = await ari(repo, ["memory", "--import", "--undo"], { cwd: worktree });
    expect(there.exitCode, there.stderr).toBe(0);
  });

  test("an undo entry, an import already undone and an unknown id exit 1, and --dry-run changes nothing", async () => {
    const shas = memoryFiles();
    const applied = await importAll(shas);
    const before = tree();
    const preview = await ariJson<Undone & { dryRun: boolean }>(repo, ["memory", "--import", "--undo", "--dry-run"]);
    expect(preview).toMatchObject({ dryRun: true, undoes: applied.ledger });
    expect(tree()).toBe(before);
    const undone = await ariJson<Undone>(repo, ["memory", "--import", "--undo"]);

    expect((await refusedUndo([undone.ledger])).message).toContain(`${undone.ledger} records an undo itself`);
    expect((await refusedUndo([applied.ledger])).message).toContain(
      `Import ${applied.ledger} was already undone by ${undone.ledger}`,
    );
    expect((await refusedUndo(["20260101T000000000Z"])).message).toContain('has no entry "20260101T000000000Z"');
    expect((await refusedUndo([])).message).toContain("no import that is not undone yet");
  });

  test("an import of local entries applied in a removed linked worktree stays decided and undoes from the main checkout", async () => {
    const shas = memoryFiles();
    const worktree = join(repo.parent, "linked");
    await repo.git("worktree", "add", "--quiet", "-b", "linked", worktree);
    const applied = await applyProposal(
      {
        entries: [
          { from: [shas["b.md"]], kind: "fact", local: true, text: "The cache host is cache.example.internal." },
        ],
        rejected: [shas["c.md"]],
      },
      "linked.json",
      worktree,
    );
    await repo.git("worktree", "remove", worktree);

    const decided = await candidates();
    expect(decided.files.map((file) => [file.name, file.status])).toEqual([
      ["a.md", "new"],
      ["b.md", "imported"],
      ["c.md", "rejected"],
    ]);
    const undone = await ariJson<Undone>(repo, ["memory", "--import", "--undo"]);
    expect(undone).toMatchObject({ removed: [{ id: applied.created[0]?.id, tier: "local" }], undoes: applied.ledger });
    expect((await candidates()).pending).toBe(3);
  });
});
