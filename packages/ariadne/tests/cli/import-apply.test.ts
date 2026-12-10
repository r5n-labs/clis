import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { projectMemory, turnAutoMemoryOff, writeMemory, writeProposal } from "../helpers/claude-memory";
import { ari, ariJson } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { addEntries, configure, entry } from "../memory/helpers";

type Created = { id: string; kind: string; tier: string; from: string[] };
type Applied = { ledger: string; created: Created[]; imported: string[]; rejected: string[]; dryRun?: boolean };
type Candidates = {
  pending: number;
  files: { name: string; status: string; body: string | null; worktree: string | null }[];
};
type Failure = { error: { message: string; hint: string; exitCode: number } };
type Check = { name: string; status: string; detail: string; hint: string | null };

const PRIVATE_DIRECTORY = 0o700;
const PRIVATE_FILE = 0o600;
const MODE_BITS = 0o777;
const LOCAL_ID = /^local:[0-9a-f]{12}$/;
const HINT = "Fix the proposal file, then run 'ari memory --import --apply <file>' again";

const repo = perTestRepo(async () => {
  const created = await seededRepo({ "README.md": "# fixture\n" });
  turnAutoMemoryOff(created);
  await created.commitAll("settings");
  return created;
});

function local(path = ""): string {
  return join(repo.root, ".git", "ari", "local", path);
}

function memoryFiles() {
  return writeMemory(projectMemory(repo), {
    "MEMORY.md": "- [Testing](feedback_testing.md)\n",
    "feedback_testing.md": { body: "Run the whole suite before a commit.", type: "feedback" },
    "project_db.md": { body: "The staging database is db.example.internal.", type: "project" },
    "user_role.md": { body: "The person reviews infrastructure changes.", type: "user" },
  });
}

function validProposal(shas: Record<string, string>): object {
  return {
    entries: [
      {
        from: [shas["feedback_testing.md"]],
        kind: "constraint",
        local: false,
        text: "Run the whole suite before a commit.",
      },
      {
        from: [shas["project_db.md"]],
        kind: "fact",
        local: true,
        scope: ["src/**"],
        text: "The staging database is db.example.internal.",
      },
    ],
    reason: "First import",
    rejected: [shas["MEMORY.md"]],
    source: "claude",
  };
}

async function candidates(cwd?: string, extra: string[] = []): Promise<Candidates> {
  return ariJson<Candidates>(repo, ["memory", "--import", ...extra], { cwd });
}

function statusOf(document: Candidates, name: string): string | undefined {
  return document.files.find((file) => file.name === name)?.status;
}

function listing(directory: string): string[] {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { recursive: true })
    .map(String)
    .sort()
    .map((name) => {
      const path = join(directory, name);
      return statSync(path).isFile() ? `${name}:${readFileSync(path, "utf8")}` : name;
    });
}

async function world(): Promise<string> {
  const status = await repo.git("status", "--porcelain", "--untracked-files=all");
  return JSON.stringify({ local: listing(local()), status });
}

async function refused(proposal: object, name = "proposal.json"): Promise<string> {
  const before = await world();
  const result = await ari(repo, ["memory", "--import", "--apply", writeProposal(repo, proposal, name), "--json"]);
  expect(result.exitCode, result.stderr).toBe(1);
  const { error } = JSON.parse(result.stdout) as Failure;
  expect(error.hint).toBe(HINT);
  expect(await world()).toBe(before);
  return error.message;
}

describe("ari memory --import --apply", () => {
  test("writes committed and local entries with provenance, records the ledger and stops the files being pending", async () => {
    const shas = memoryFiles();
    const applied = await ariJson<Applied>(repo, [
      "memory",
      "--import",
      "--apply",
      writeProposal(repo, validProposal(shas)),
    ]);

    const [committed, localEntry] = applied.created;
    expect(committed).toEqual({
      from: [shas["feedback_testing.md"]],
      id: "run-the-whole-suite-before-a",
      kind: "constraint",
      tier: "committed",
    });
    expect(localEntry).toMatchObject({ from: [shas["project_db.md"]], kind: "fact", tier: "local" });
    expect(localEntry?.id).toMatch(LOCAL_ID);
    expect(applied.imported).toEqual([shas["feedback_testing.md"], shas["project_db.md"]].sort());
    expect(applied.rejected).toEqual([shas["MEMORY.md"]]);

    const committedText = repo.read(".ari/knowledge/run-the-whole-suite-before-a.md");
    expect(committedText).toContain(`sources: ["claude-memory:${shas["feedback_testing.md"]}"]`);
    expect(committedText).toContain('status: "active"');
    const localFile = local(`knowledge/${localEntry?.id.slice("local:".length)}.md`);
    expect(readFileSync(localFile, "utf8")).toContain(`sources: ["claude-memory:${shas["project_db.md"]}"]`);
    expect(statSync(localFile).mode & MODE_BITS).toBe(PRIVATE_FILE);
    for (const directory of [local(), local("knowledge"), local("imports")]) {
      expect(statSync(directory).mode & MODE_BITS, directory).toBe(PRIVATE_DIRECTORY);
    }
    const ledgerFile = local(`imports/${applied.ledger}.json`);
    expect(statSync(ledgerFile).mode & MODE_BITS).toBe(PRIVATE_FILE);
    expect(JSON.parse(readFileSync(ledgerFile, "utf8"))).toMatchObject({
      created: [
        { id: committed?.id, tier: "committed" },
        { id: localEntry?.id, tier: "local" },
      ],
      kind: "import",
      reason: "First import",
      source: "claude",
      version: 1,
      worktree: repo.root,
    });

    expect(await repo.git("status", "--porcelain", "--untracked-files=all")).toBe(
      "?? .ari/knowledge/run-the-whole-suite-before-a.md",
    );
    const after = await candidates();
    expect(after.pending).toBe(1);
    expect(after.files.map((file) => [file.name, file.status, file.body === null])).toEqual([
      ["MEMORY.md", "rejected", true],
      ["feedback_testing.md", "imported", true],
      ["project_db.md", "imported", true],
      ["user_role.md", "new", false],
    ]);

    writeMemory(projectMemory(repo), { "MEMORY.md": "- [Testing](feedback_testing.md)\n- edited\n" });
    const edited = await candidates();
    expect(statusOf(edited, "MEMORY.md")).toBe("changed");
    expect(edited.pending).toBe(2);
  });

  test("a clone that holds the committed entries but no ledger reads their files as imported", async () => {
    const shas = memoryFiles();
    await ariJson<Applied>(repo, ["memory", "--import", "--apply", writeProposal(repo, validProposal(shas))]);
    await repo.commitAll("import");
    const clone = join(repo.parent, "clone");
    await repo.gitIn(repo.parent, "clone", "--quiet", repo.root, clone);

    const document = await candidates(clone, ["--from", projectMemory(repo)]);
    expect(statusOf(document, "feedback_testing.md")).toBe("imported");
    expect(statusOf(document, "project_db.md")).toBe("new");
    expect(statusOf(document, "MEMORY.md")).toBe("new");
  });

  test("an import committed on a linked worktree's branch reads as elsewhere until that worktree is removed", async () => {
    const shas = memoryFiles();
    const worktree = join(repo.parent, "linked");
    await repo.git("worktree", "add", "--quiet", "-b", "linked", worktree);
    const proposal = writeProposal(repo, {
      entries: [
        { from: [shas["feedback_testing.md"]], kind: "constraint", local: false, text: "Run the whole suite." },
      ],
      source: "claude",
    });
    const applied = await ari(repo, ["memory", "--import", "--apply", proposal], { cwd: worktree });
    expect(applied.exitCode, applied.stderr).toBe(0);
    await repo.gitIn(worktree, "add", "--all");
    await repo.gitIn(worktree, "commit", "--quiet", "--message", "import on a branch");

    const held = await candidates();
    expect(held.files.find((file) => file.name === "feedback_testing.md")).toMatchObject({
      body: null,
      status: "elsewhere",
      worktree,
    });
    expect(held.pending).toBe(3);

    await repo.git("worktree", "remove", worktree);
    const gone = await candidates();
    expect(statusOf(gone, "feedback_testing.md")).toBe("elsewhere");
    expect(gone.pending).toBe(4);
    const doctor = JSON.parse((await ari(repo, ["doctor", "--json"])).stdout) as { checks: Check[] };
    const check = doctor.checks.find((item) => item.name === "Claude Code memory import");
    expect(check).toMatchObject({ hint: "ari memory --import", status: "warn" });
    expect(check?.detail).toContain(`1 of them were imported in ${worktree}, which no longer exists`);
  });

  test("each problem of the design's list exits 1, names the problem and changes nothing", async () => {
    const shas = memoryFiles();
    const feedback = shas["feedback_testing.md"] ?? "";
    const user = shas["user_role.md"] ?? "";
    const unknown = "f".repeat(64);
    const fact = (fields: object): object => ({
      from: [feedback],
      kind: "fact",
      local: false,
      text: "A fact.",
      ...fields,
    });
    addEntries(repo, entry({ id: "known-fact", text: "Builds use bun." }));
    await ari(repo, ["note", "--local", "The VPN host is gate.corp."]);

    expect(await refused({ entries: [fact({})], extra: true, source: "claude" })).toContain('unknown key "extra"');
    expect(await refused({ entries: [fact({})] })).toContain('source is required and must be "claude"');
    expect(await refused({ entries: [fact({})], source: "codex" })).toContain('source must be "claude", got "codex"');
    expect(
      await refused({ entries: [{ from: [feedback], kind: "fact", text: "A fact." }], source: "claude" }),
    ).toContain("entries[0].local is required");
    expect(await refused({ entries: [fact({ kind: "rumour" })], source: "claude" })).toContain("entries[0].kind");
    expect(await refused({ entries: [fact({ from: [unknown] })], source: "claude" })).toContain(
      `entries[0].from[0] names ${unknown}, which no file in ${projectMemory(repo)} has now; run 'ari memory --import' again`,
    );
    expect(await refused({ rejected: [unknown], source: "claude" })).toContain(`rejected[0] names ${unknown}`);
    expect(await refused({ entries: [fact({})], rejected: [feedback], source: "claude" })).toContain(
      `${feedback} is both in entries[0].from and in rejected`,
    );
    expect(await refused({ entries: [fact({ text: "Mail someone@example.org first." })], source: "claude" })).toContain(
      'entries[0] would be committed, but its text holds an e-mail address (line 1); set "local": true or rewrite it',
    );
    expect(await refused({ entries: [fact({ from: [user] })], source: "claude" })).toContain(
      'entries[0] would commit a fact from a personal memory file; set "local": true',
    );
    expect(await refused({ entries: [fact({ text: "Builds  use BUN." })], source: "claude" })).toContain(
      "entries[0] repeats the active entry known-fact",
    );
    expect(
      await refused({ entries: [fact({ text: "The VPN host is gate.corp.", local: true })], source: "claude" }),
    ).toContain("entries[0] repeats the active entry local:");
    expect(await refused({ entries: [fact({}), fact({ text: "a  FACT." })], source: "claude" })).toContain(
      "entries[1] repeats entries[0]",
    );
    expect(await refused({ entries: [], rejected: [], source: "claude" })).toContain("there is nothing to apply");

    configure(repo, { maxBytes: 40, maxEntryBytes: 30 });
    expect(await refused({ entries: [fact({ text: "x".repeat(31) })], source: "claude" })).toContain(
      "entries[0].text is 31 bytes",
    );
    expect(await refused({ entries: [fact({ local: true, text: "y".repeat(30) })], source: "claude" })).toContain(
      "over knowledge.maxBytes (40)",
    );
  });

  test("a committed entry that repeats a local entry is refused with the local twin message", async () => {
    const shas = memoryFiles();
    await ari(repo, ["note", "--local", "The VPN host answers slowly."]);

    const message = await refused({
      entries: [
        { from: [shas["feedback_testing.md"]], kind: "fact", local: false, text: "The VPN host answers slowly." },
      ],
      source: "claude",
    });
    expect(message).toMatch(
      /entries\[0\] repeats the local entry local:[0-9a-f]{12}; local entries stay in this clone/,
    );
  });

  test("a proposal file that a commit could carry is refused, in the checkout and in a linked worktree", async () => {
    const shas = memoryFiles();
    const proposal = { rejected: [shas["MEMORY.md"]], source: "claude" };
    const worktree = join(repo.parent, "linked");
    await repo.git("worktree", "add", "--quiet", "-b", "linked", worktree);

    const paths = [
      join(repo.root, ".ari", "designs", "proposal.json"),
      join(repo.root, "proposal.json"),
      join(worktree, "proposal.json"),
    ];
    for (const path of paths) {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, JSON.stringify(proposal));
      const before = await world();
      const result = await ari(repo, ["memory", "--import", "--apply", path, "--json"]);
      expect(result.exitCode, path).toBe(1);
      const { error } = JSON.parse(result.stdout) as Failure;
      expect(error.message).toContain(`${path} is inside`);
      expect(error.message).toContain("and not ignored by git, so a commit could carry its private text");
      expect(await world()).toBe(before);
    }

    repo.write(".gitignore", "ignored/\n");
    repo.write("ignored/proposal.json", JSON.stringify(proposal));
    const ignored = await ari(repo, ["memory", "--import", "--apply", join(repo.root, "ignored", "proposal.json")]);
    expect(ignored.exitCode, ignored.stderr).toBe(0);
  });

  test("a proposal file that does not exist exits 1 with the proposal hint, with and without --dry-run", async () => {
    memoryFiles();
    const missing = join(repo.parent, "proposals", "missing.json");
    const before = await world();
    for (const extra of [[], ["--dry-run"]]) {
      const result = await ari(repo, ["memory", "--import", "--apply", missing, ...extra, "--json"]);
      expect(result.exitCode, result.stderr).toBe(1);
      const { error } = JSON.parse(result.stdout) as Failure;
      expect(error.message).toBe(`The proposal file ${missing} does not exist`);
      expect(error.hint).toBe(HINT);
    }
    expect(await world()).toBe(before);
  });

  test("lists every problem of a proposal in one message: two schema problems and a privacy one", async () => {
    const shas = memoryFiles();
    const message = await refused({
      entries: [
        { from: [shas["feedback_testing.md"]], kind: "rumour", local: false, text: "One." },
        { from: [], kind: "fact", local: true, text: "Two." },
        { from: [shas["project_db.md"]], kind: "fact", local: false, text: "Host db.example.internal is slow." },
      ],
      source: "claude",
    });
    expect(message).toContain("The import proposal has 3 problem(s):");
    expect(message).toContain("entries[0].kind");
    expect(message).toContain("entries[1].from must name at least one file");
    expect(message).toContain("entries[2] would be committed, but its text holds an internal host name (line 1)");
  });

  test("--dry-run runs the same checks, writes nothing and prints the ids an apply would create", async () => {
    const shas = memoryFiles();
    const file = writeProposal(repo, validProposal(shas));
    const before = await world();

    const preview = await ariJson<Applied>(repo, ["memory", "--import", "--apply", file, "--dry-run"]);
    expect(preview.dryRun).toBe(true);
    expect(await world()).toBe(before);
    const failed = await ari(repo, [
      "memory",
      "--import",
      "--apply",
      writeProposal(repo, { source: "claude" }, "empty.json"),
      "--dry-run",
    ]);
    expect(failed.exitCode).toBe(1);

    const applied = await ariJson<Applied>(repo, ["memory", "--import", "--apply", file]);
    expect(applied.created).toEqual(preview.created);
    expect(applied.imported).toEqual(preview.imported);
    expect(applied.rejected).toEqual(preview.rejected);
  });
});
