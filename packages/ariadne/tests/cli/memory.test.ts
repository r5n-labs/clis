import { describe, expect, test } from "bun:test";
import { ari, ariJson, expectOk } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { AGENTS_BLOCK, SESSION_MEMORY } from "../helpers/session-text";
import { addEntries, entry } from "../memory/helpers";
import { DESIGN, designText, startSdlc } from "../snapshots/helpers";

type Failure = { error: { _tag: string; message: string; hint: string; exitCode: number } };
type Described = { name: string; options: { flag: string }[] };
type DescribedOption = { flag: string; description: string };

const RETIRED_NAMES = ["ari knowledge", "ari snapshot ", "ari snapshot'", "ari snapshot`", "ari sleep"];

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function seedKnowledge(): void {
  addEntries(
    repo,
    entry({ id: "builds-use-bun", text: "Builds use bun, not npm." }),
    entry({ id: "profile-rule", kind: "constraint", text: "Profile resolution stays synchronous." }),
    entry({ id: "old-fact", status: "archived", text: "Builds once used make." }),
  );
}

async function keys(args: readonly string[], exitCode = 0): Promise<string[]> {
  const result = await ari(repo, [...args, "--json"]);
  expect(result.exitCode, `ari ${args.join(" ")}: ${result.stderr}`).toBe(exitCode);
  return Object.keys(JSON.parse(result.stdout)).sort();
}

async function usageError(args: readonly string[]): Promise<Failure["error"]> {
  const result = await ari(repo, [...args, "--json"]);
  expect(result.exitCode, `ari ${args.join(" ")}`).toBe(2);
  const { error } = JSON.parse(result.stdout) as Failure;
  expect(error.hint, `the hint of ari ${args.join(" ")}`).toMatch(/'ari (memory|verify) /);
  return error;
}

describe("ari memory over knowledge entries", () => {
  test("bare lists the active entries, --all adds archived ones, and an id shows one", async () => {
    seedKnowledge();

    const active = await ariJson<{ entries: { id: string }[] }>(repo, ["memory"]);
    expect(active.entries.map((item) => item.id)).toEqual(["builds-use-bun", "profile-rule"]);
    const all = await ariJson<{ entries: { id: string }[] }>(repo, ["memory", "--all"]);
    expect(all.entries.map((item) => item.id)).toEqual(["builds-use-bun", "old-fact", "profile-rule"]);
    expect(await keys(["memory", "builds-use-bun"])).toEqual(["entry", "uses"]);
  });

  test("--search ranks entries, and an entry id that equals a word of the surface is still shown", async () => {
    seedKnowledge();
    addEntries(repo, entry({ id: "search", text: "An entry called search." }));

    const found = await ariJson<{ query: string; matches: { entry: { id: string } }[] }>(repo, [
      "memory",
      "--search",
      "builds",
      "bun",
      "--all",
    ]);
    expect(found.query).toBe("builds bun");
    expect(found.matches.map((match) => match.entry.id)).toContain("builds-use-bun");
    expect((await ariJson<{ entry: { id: string } }>(repo, ["memory", "search"])).entry.id).toBe("search");
    const text = await expectOk(repo, ["memory", "--search", "bun"]);
    expect(text.stdout).toMatch(/^\d\.\d{2} builds-use-bun \(fact\)/);
  });

  test("<id> --archive needs --force for a constraint, and <id> --unarchive gives the entry back", async () => {
    seedKnowledge();

    const refused = await ari(repo, ["memory", "profile-rule", "--archive"]);
    expect(refused.exitCode).toBe(1);
    expect(refused.stderr).toContain("ari memory profile-rule --archive --force");
    expect(await ariJson<object>(repo, ["memory", "profile-rule", "--archive", "--force"])).toMatchObject({
      id: "profile-rule",
      status: "archived",
    });
    expect(await ariJson<object>(repo, ["memory", "profile-rule", "--unarchive"])).toMatchObject({
      id: "profile-rule",
      status: "active",
    });
  });
});

describe("ari memory over snapshots and the sleep pass", () => {
  test("--snapshot saves, --snapshots lists and shows, and --restore restores, each with its old document", async () => {
    const id = await startSdlc(repo);
    repo.write(DESIGN, designText("v1"));

    const saved = await ariJson<{ id: string; saved: boolean; task: string }>(repo, [
      "memory",
      "--snapshot",
      "--reason",
      "design ready",
      "--task",
      id,
    ]);
    expect(saved).toMatchObject({ saved: true, task: id });
    expect(await keys(["memory", "--snapshots", "--task", id])).toEqual(["entries", "unreadable"]);
    expect(await keys(["memory", "--snapshots", saved.id])).toEqual(["entry", "integrity"]);

    repo.write(DESIGN, designText("v2"));
    const preview = await ariJson<{ dryRun: boolean }>(repo, ["memory", "--restore", saved.id, "--dry-run"]);
    expect(preview.dryRun).toBe(true);
    expect(repo.read(DESIGN)).toBe(designText("v2"));
    expect(await keys(["memory", "--restore", saved.id])).toEqual([
      "context",
      "dryRun",
      "ledger",
      "notRestored",
      "notice",
      "snapshot",
      "task",
      "unchanged",
      "written",
    ]);
    expect(repo.read(DESIGN)).toBe(designText("v1"));
  });

  test("--sleep runs, previews, runs when due and undoes the pass with its old documents", async () => {
    seedKnowledge();
    addEntries(repo, entry({ id: "builds-use-bun-too", text: "Builds use bun, not npm." }));

    expect(await keys(["memory", "--sleep", "--dry-run"])).toEqual([
      "activeBytes",
      "archived",
      "candidates",
      "changes",
      "dryRun",
      "maxBytes",
      "pruned",
    ]);
    expect(await keys(["memory", "--sleep", "--if-due", "--dry-run"])).toEqual(["due", "sleep"]);
    expect(await keys(["memory", "--sleep"])).toEqual([
      "activeBytes",
      "archived",
      "candidates",
      "ledger",
      "maxBytes",
      "pruned",
    ]);
    expect(await keys(["memory", "--sleep", "--undo", "--dry-run"])).toContain("undoes");
    expect(await keys(["memory", "--sleep", "--undo"])).toContain("ledger");
  });
});

describe("ari verify --replay", () => {
  test("prints the replay report, and bare ari verify keeps its document", async () => {
    await repo.commitAll("second");

    expect(await keys(["verify", "--replay"])).toEqual(["changed", "commit", "regressed", "since", "tasks"]);
    expect(await keys(["verify", "--replay", "--since", "HEAD~1"])).toEqual([
      "changed",
      "commit",
      "regressed",
      "since",
      "tasks",
    ]);
    const verifyKeys = ["configChanges", "failed", "mode", "ref", "tasks", "uncovered"];
    expect(await keys(["verify"])).toEqual(verifyKeys);
    expect(await keys(["verify", "--all"])).toEqual(verifyKeys);
  });
});

describe("the mode rules of ari memory and ari verify", () => {
  test.each([
    ["two modes", ["memory", "--search", "--sleep", "x"], "--search and --sleep exclude each other"],
    ["two operands without a mode", ["memory", "one", "two"], "ari memory shows one entry, but got 2 words"],
    ["--search without words", ["memory", "--search"], "--search needs at least one word"],
    ["--archive without an id", ["memory", "--archive"], "--archive needs exactly one entry id"],
    ["--unarchive with two ids", ["memory", "a", "b", "--unarchive"], "--unarchive needs exactly one entry id"],
    ["--restore without an id", ["memory", "--restore"], "--restore needs exactly one snapshot id"],
    ["--snapshots with two ids", ["memory", "--snapshots", "a", "b"], "--snapshots shows at most one snapshot"],
    ["--snapshot with an id", ["memory", "--snapshot", "a"], "--snapshot saves a new snapshot and takes no id"],
    ["--snapshots with --reason", ["memory", "--snapshots", "--reason", "x"], "--reason applies only with --snapshot"],
    ["--all on an entry", ["memory", "a", "--all"], "--all applies only to the list of entries and to --search"],
    ["--all with --snapshots", ["memory", "--snapshots", "--all"], "--all applies only"],
    ["--force on the list", ["memory", "--force"], "--force applies only with --archive or --sleep --apply"],
    [
      "--force on a bare sleep",
      ["memory", "--sleep", "--force"],
      "--force applies only with --archive or --sleep --apply",
    ],
    ["--reason on an entry", ["memory", "a", "--reason", "x"], "--reason applies only with --snapshot"],
    ["--task on an entry", ["memory", "a", "--task", "x"], "--task applies only to the list, --search, --snapshot"],
    ["--task on one snapshot", ["memory", "--snapshots", "a", "--task", "x"], "--task applies only"],
    [
      "--dry-run on the list",
      ["memory", "--dry-run"],
      "--dry-run applies only with --restore, --sleep, --import --apply or --import --undo",
    ],
    ["--if-due without --sleep", ["memory", "--if-due"], "--if-due applies only with --sleep"],
    ["--apply without --sleep", ["memory", "--apply", "p.json"], "--apply applies only with --sleep or --import"],
    ["--undo without --sleep", ["memory", "--undo"], "--undo applies only with --sleep or --import"],
    ["a ledger id without --undo", ["memory", "--sleep", "x"], "A ledger id needs --undo"],
    ["--undo with --if-due", ["memory", "--sleep", "--undo", "--if-due"], "--undo cannot be combined with --if-due"],
    ["--apply with --if-due", ["memory", "--sleep", "--apply", "p.json", "--if-due"], "--if-due cannot be combined"],
    ["--superseded-by on the list", ["memory", "--superseded-by", "x"], "--superseded-by applies only with --archive"],
    [
      "--superseded-by with --unarchive",
      ["memory", "a", "--unarchive", "--superseded-by", "x"],
      "--superseded-by applies only with --archive",
    ],
    [
      "--superseded-by with --sleep",
      ["memory", "--sleep", "--superseded-by", "x"],
      "--superseded-by applies only with --archive",
    ],
    [
      "--superseded-by with --import",
      ["memory", "--import", "--superseded-by", "x"],
      "--superseded-by applies only with --archive",
    ],
    ["--since without --replay", ["verify", "--since", "HEAD"], "--since applies only with --replay"],
    ["--replay with --all", ["verify", "--replay", "--all"], "--replay cannot be combined with --all"],
    ["--replay with --base", ["verify", "--replay", "--base", "HEAD"], "--replay cannot be combined with --base"],
  ])("%s exits 2 with a hint that shows the right form", async (_name, args, message) => {
    expect((await usageError(args)).message).toContain(message);
  });

  test("the near misses name the command that was meant", async () => {
    expect((await usageError(["memory", "one", "two"])).hint).toContain("ari memory --search <words...>");
    expect((await usageError(["memory", "--snapshot", "20261202T101530123Z"])).hint).toBe(
      "Run 'ari memory --snapshots 20261202T101530123Z' to show snapshot 20261202T101530123Z",
    );
    expect((await usageError(["memory", "--snapshots", "--reason", "x"])).message).toContain(
      "--snapshots lists or shows snapshots, --snapshot saves one",
    );
    for (const flag of [["--undo"], ["--apply", "p.json"]]) {
      const { hint } = await usageError(["memory", ...flag]);
      expect(hint, flag.join(" ")).toContain("ari memory --sleep [--dry-run]");
      expect(hint, flag.join(" ")).toContain("ari memory --import --undo [<ledger-id>] [--dry-run]");
    }
    expect((await usageError(["memory", "--dry-run"])).hint).toContain(
      "'ari memory --import --apply <file> --dry-run'",
    );
  });
});

describe("the texts that teach the memory commands", () => {
  test("note and context keep their options", async () => {
    const help = await ariJson<{ commands: Described[] }>(repo, ["--help"]);
    const flags = (name: string): string[] =>
      help.commands.find((command) => command.name === name)?.options.map((option) => option.flag) ?? [];

    expect(flags("note")).toEqual(expect.arrayContaining(["--global", "--kind", "--scope"]));
    expect(flags("context")).toEqual(expect.arrayContaining(["--budget"]));
    expect(flags("note")).toEqual(expect.arrayContaining(["--supersedes", "--force"]));
    expect(flags("memory")).toEqual(expect.arrayContaining(["--superseded-by"]));
    const described = (name: string, flag: string): string =>
      (
        help.commands.find((command) => command.name === name)?.options.find((option) => option.flag === flag) as
          | DescribedOption
          | undefined
      )?.description ?? "";
    expect(described("note", "--kind")).toContain("with --supersedes, the old entry's kind");
    expect(described("note", "--scope")).toContain("with --supersedes, the old entry's scope");
    expect(described("memory", "--undo")).toContain("default: the latest pass or --apply that changed knowledge");
    expect(described("memory", "--superseded-by")).toBe(
      "With --archive: the active committed entry that replaces it, recorded as its supersededBy",
    );
  });

  test("session start, the managed block and the design template name the memory command and no retired one", async () => {
    const started = await ari(repo, ["hook", "claude", "session-start"], {
      stdin: JSON.stringify({ cwd: repo.root, source: "startup" }),
    });
    const memory = started.stdout.slice(started.stdout.indexOf("Memory:")).trimEnd();
    expect(memory).toBe(SESSION_MEMORY.join("\n"));

    await expectOk(repo, ["install"]);
    const block = repo.read("AGENTS.md");
    expect(block).toBe(`${AGENTS_BLOCK}\n`);
    expect(block).toContain("`ari memory --snapshot`");

    const created = await ariJson<{ id: string }>(repo, ["task", "--new", "Design it", "--pack", "feature"]);
    const template = repo.read(`.ari/designs/${created.id}.md`);
    expect(template).toContain("find them with ari memory --search <words>");

    for (const text of [memory, block, template]) {
      for (const retired of RETIRED_NAMES) expect(text).not.toContain(retired);
    }
  });
});
