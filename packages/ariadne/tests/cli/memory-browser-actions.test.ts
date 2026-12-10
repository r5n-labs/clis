import { describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ariJson, expectOk } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { seedAllKinds, seedTasks, stateFiles, writeEntry } from "../helpers/memory-browser";
import { CANCEL, inTerminalSteps, prompts, type Step, type StepSession } from "../helpers/terminal";

const MEMORY = "Memory";
const ENTRIES = "Knowledge entries";
const FILTER = "Filter knowledge";
const TASK = "learn-things";

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n", "docs/guide.md": "guide\n" }));

function step(kind: Step["kind"], message: string, answer: Step["answer"]): Step {
  return { answer, kind, message };
}

function file(id: string): string {
  return join(repo.root, ".ari", "knowledge", `${id}.md`);
}

function openEntry(id: string, ...actions: Step[]): Step[] {
  return [
    step("select", MEMORY, "knowledge"),
    step("select", ENTRIES, `entry:${id}`),
    ...actions,
    step("select", `Entry ${id}`, "back"),
    step("select", ENTRIES, "back"),
    step("select", MEMORY, "exit"),
  ];
}

async function asTheCommandLeavesIt(id: string, args: readonly string[], original: string): Promise<string> {
  const browsed = readFileSync(file(id), "utf8");
  writeFileSync(file(id), original);
  await expectOk(repo, ["memory", id, ...args]);
  return browsed;
}

function offered(session: StepSession, id: string): string[] {
  return (prompts(session, `Entry ${id}`)[0]?.options ?? []).map((option) => option.value);
}

describe("archive and unarchive from ari memory --browse", () => {
  test.each(["fact-old", "pattern-retry", "gotcha-cache"])(
    "archives the active %s exactly as ari memory <id> --archive does",
    async (id) => {
      seedAllKinds(repo, TASK);
      const original = readFileSync(file(id), "utf8");

      const session = await inTerminalSteps(
        repo,
        ["memory", "--browse"],
        openEntry(id, step("select", `Entry ${id}`, "archive")),
      );

      expect(offered(session, id)).toEqual(["back", "archive"]);
      expect(prompts(session, `Entry ${id}`)[1]?.options.map((option) => option.value)).toEqual(["back", "unarchive"]);
      const browsed = await asTheCommandLeavesIt(id, ["--archive"], original);
      expect(browsed).not.toBe(original);
      expect(browsed).toBe(readFileSync(file(id), "utf8"));
    },
  );

  test("a constraint or decision is archived only after a confirm that defaults to no", async () => {
    seedAllKinds(repo, TASK);
    const original = readFileSync(file("decision-store"), "utf8");
    const question = "Archive the decision decision-store? Constraints and decisions are archived only on purpose.";

    const session = await inTerminalSteps(
      repo,
      ["memory", "--browse"],
      openEntry(
        "decision-store",
        step("select", "Entry decision-store", "archive"),
        step("confirm", question, false),
        step("select", "Entry decision-store", "archive"),
        step("confirm", question, true),
      ),
    );

    const confirms = prompts(session, question);
    expect(confirms.map((prompt) => prompt.initial)).toEqual([false, false]);
    expect(prompts(session, "Entry decision-store").map((prompt) => prompt.options[1]?.value)).toEqual([
      "archive",
      "archive",
      "unarchive",
    ]);
    const browsed = await asTheCommandLeavesIt("decision-store", ["--archive", "--force"], original);
    expect(browsed).toBe(readFileSync(file("decision-store"), "utf8"));
  });

  test("unarchive gives a duplicate that the sleep pass archived its original bytes back", async () => {
    writeEntry(repo, { created: "2026-01-01", id: "build-a", text: "The build uses Bun 1.4." });
    writeEntry(repo, { created: "2026-02-01", id: "build-b", text: "the  build uses bun 1.4." });
    const before = readFileSync(file("build-b"), "utf8");
    const report = await ariJson<{ archived: { id: string }[] }>(repo, ["memory", "--sleep"]);
    expect(report.archived.map((row) => row.id)).toEqual(["build-b"]);

    const session = await inTerminalSteps(
      repo,
      ["memory", "--browse"],
      [
        step("select", MEMORY, "knowledge"),
        step("select", ENTRIES, "filter"),
        step("select", FILTER, "status"),
        step("select", "Entries to show", "all"),
        step("select", FILTER, "back"),
        ...openEntry("build-b", step("select", "Entry build-b", "unarchive")).slice(1),
      ],
    );

    expect(offered(session, "build-b")).toEqual(["back", "unarchive"]);
    expect(readFileSync(file("build-b"), "utf8")).toBe(before);
  });

  test("an Exit is shown and the browser goes on, and Escape returns one level at every prompt", async () => {
    seedAllKinds(repo, TASK);

    const session = await inTerminalSteps(
      repo,
      ["memory", "--browse"],
      [
        step("select", MEMORY, "knowledge"),
        step("select", ENTRIES, "entry:gone-entry"),
        step("select", ENTRIES, "filter"),
        step("select", FILTER, "kinds"),
        step("multiselect", "Kinds to show", CANCEL),
        step("select", FILTER, "paths"),
        step("text", "Entries that apply to these paths", "/etc/**"),
        step("select", FILTER, "paths"),
        step("text", "Entries that apply to these paths", CANCEL),
        step("select", FILTER, CANCEL),
        step("select", ENTRIES, "entry:fact-old"),
        step("select", "Entry fact-old", CANCEL),
        step("select", ENTRIES, CANCEL),
        step("select", MEMORY, "search"),
        step("text", "Search knowledge for", CANCEL),
        step("select", MEMORY, CANCEL),
      ],
    );

    expect(session.exitCode).toBe(0);
    const warnings = session.events.filter((event) => event.type === "log" && event.level !== "info");
    expect(warnings.map((event) => (event.type === "log" ? event.text : ""))).toEqual([
      'Knowledge entry "gone-entry" does not exist',
      expect.stringMatching(/^--path holds an invalid glob:/),
    ]);
    const infos = session.events.filter((event) => event.type === "log" && event.level === "info");
    expect(infos.map((event) => (event.type === "log" ? event.text : ""))).toContain(
      "Run 'ari memory --all' to see every entry",
    );
    expect(prompts(session, FILTER)[1]?.options.find((option) => option.value === "paths")?.hint).toBe("all paths");
  });

  test("no session offers, names or performs a snapshot restore", async () => {
    const tasks = await seedTasks(repo);
    seedAllKinds(repo, tasks.done);
    await ariJson(repo, ["memory", "--snapshot", "--reason", "before browsing"]);
    await repo.commitAll("knowledge");
    const snapshots = await ariJson<{ entries: { id: string }[] }>(repo, ["memory", "--snapshots"]);
    const [snapshot] = snapshots.entries;
    const designs = stateFiles(repo, ".ari/designs");

    const session = await inTerminalSteps(
      repo,
      ["memory", "--browse"],
      [
        step("select", MEMORY, "knowledge"),
        step("select", ENTRIES, "filter"),
        step("select", FILTER, "kinds"),
        step("multiselect", "Kinds to show", ["fact", "decision"]),
        step("select", FILTER, "status"),
        step("select", "Entries to show", "all"),
        step("select", FILTER, "tier"),
        step("select", "Tier to show", "committed"),
        step("select", FILTER, "task"),
        step("select", "Entries from task", `task:${tasks.done}`),
        step("select", FILTER, "paths"),
        step("text", "Entries that apply to these paths", "docs/**"),
        step("select", FILTER, "clear"),
        step("select", FILTER, "back"),
        step("select", ENTRIES, "entry:fact-old"),
        step("select", "Entry fact-old", "archive"),
        step("select", "Entry fact-old", "unarchive"),
        step("select", "Entry fact-old", "back"),
        step("select", ENTRIES, "entry:fact-new"),
        step("select", "Entry fact-new", `task:${tasks.done}`),
        step("select", `Task ${tasks.done}`, "back"),
        step("select", "Entry fact-new", "back"),
        step("select", ENTRIES, "back"),
        step("select", MEMORY, "search"),
        step("text", "Search knowledge for", "builds"),
        step("select", 'Matches for "builds"', "back"),
        step("select", MEMORY, "tasks"),
        step("select", "Tasks", `task:${tasks.active}`),
        step("select", `Task ${tasks.active}`, "snapshots"),
        step("select", `Snapshots of ${tasks.active} in this worktree`, `snapshot:${snapshot?.id}`),
        step("select", `Snapshots of ${tasks.active} in this worktree`, "back"),
        step("select", `Task ${tasks.active}`, "back"),
        step("select", "Tasks", "back"),
        step("select", MEMORY, "snapshots"),
        step("select", "Snapshots in this worktree", "back"),
        step("select", MEMORY, "exit"),
      ],
    );

    for (const prompt of prompts(session)) {
      expect(prompt.message).not.toContain("--restore");
      for (const option of prompt.options) {
        expect(option.value).not.toBe("restore");
        expect(`${option.label} ${option.hint ?? ""}`).not.toContain("--restore");
      }
    }
    expect(await ariJson(repo, ["memory", "--snapshots"])).toEqual(snapshots);
    expect(stateFiles(repo, ".ari/designs")).toEqual(designs);
    expect(readFileSync(file("fact-old"), "utf8")).toContain('status: "active"');
  });
});
