import { describe, expect, test } from "bun:test";
import { ariJson } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import {
  BEL,
  CR,
  ESC,
  ESCAPES,
  HIDDEN_TEXT,
  type Listed,
  listedIds,
  RLO,
  searchedIds,
  seedAllKinds,
  stdoutOf,
  withoutRaw,
  writeEntry,
} from "../helpers/memory-browser";
import { CANCEL, inTerminalSteps, notes, type Prompted, prompts, type Step, values } from "../helpers/terminal";

const TASK_TITLE = "Learn things";
const MEMORY = "Memory";
const ENTRIES = "Knowledge entries";
const FILTER = "Filter knowledge";
const DESIGN_ORDER = [
  "constraint-imported",
  "constraint-sync",
  "decision-store",
  "gotcha-cache",
  "pattern-retry",
  "fact-new",
  "fact-old",
];

const repo = perTestRepo(() =>
  seededRepo({ "README.md": "# fixture\n", "docs/guide.md": "guide\n", "src/app/main.ts": "m\n" }),
);

function step(kind: Step["kind"], message: string, answer: Step["answer"]): Step {
  return { answer, kind, message };
}

async function seeded(): Promise<string> {
  const { id } = await ariJson<{ id: string }>(repo, ["task", "--new", TASK_TITLE]);
  seedAllKinds(repo, id);
  await repo.commitAll("knowledge");
  return id;
}

function entryIds(prompt: Prompted | undefined): string[] {
  return values(prompt)
    .filter((value) => value.startsWith("entry:"))
    .map((value) => value.slice("entry:".length));
}

function statusesIn(prompt: Prompted | undefined): string[] {
  return (prompt?.options ?? []).filter((option) => option.value.startsWith("entry:")).map((o) => o.hint ?? "");
}

describe("the knowledge views of ari memory --browse", () => {
  test("lists the active entries in the design's order and marks imported ones", async () => {
    await seeded();

    const session = await inTerminalSteps(
      repo,
      ["memory", "--browse"],
      [step("select", MEMORY, "knowledge"), step("select", ENTRIES, CANCEL), step("select", MEMORY, "exit")],
    );

    const [list] = prompts(session, ENTRIES);
    expect(values(list)).toEqual(["filter", ...DESIGN_ORDER.map((id) => `entry:${id}`), "back"]);
    const labels = Object.fromEntries((list?.options ?? []).map((option) => [option.value, option.label]));
    expect(labels["entry:constraint-imported"]).toStartWith("constraint constraint-imported (imported): ");
    expect(labels["entry:fact-old"]).toBe("fact fact-old: Builds use bun.");
    expect(labels["entry:pattern-retry"]).toStartWith("pattern pattern-retry: ");
    expect(list?.options.find((option) => option.value === "entry:pattern-retry")?.hint).toBe(
      "active, committed, scope src/**, from none",
    );
    expect(prompts(session, MEMORY)[0]?.options[0]?.hint).toBe("7 active, 2 archived");
  });

  test("filters by kinds, status, task and paths, alone and combined, exactly as the flags do", async () => {
    const task = await seeded();

    const session = await inTerminalSteps(
      repo,
      ["memory", "--browse"],
      [
        step("select", MEMORY, "knowledge"),
        step("select", ENTRIES, "filter"),
        step("select", FILTER, "kinds"),
        step("multiselect", "Kinds to show", ["constraint", "decision"]),
        step("select", FILTER, "back"),
        step("select", ENTRIES, "filter"),
        step("select", FILTER, "clear"),
        step("select", FILTER, "status"),
        step("select", "Entries to show", "all"),
        step("select", FILTER, "back"),
        step("select", ENTRIES, "filter"),
        step("select", FILTER, "clear"),
        step("select", FILTER, "task"),
        step("select", "Entries from task", `task:${task}`),
        step("select", FILTER, "back"),
        step("select", ENTRIES, "filter"),
        step("select", FILTER, "clear"),
        step("select", FILTER, "paths"),
        step("text", "Entries that apply to these paths", "docs/**"),
        step("select", FILTER, "back"),
        step("select", ENTRIES, "filter"),
        step("select", FILTER, "kinds"),
        step("multiselect", "Kinds to show", ["fact", "gotcha"]),
        step("select", FILTER, "status"),
        step("select", "Entries to show", "all"),
        step("select", FILTER, "task"),
        step("select", "Entries from task", `task:${task}`),
        step("select", FILTER, "back"),
        step("select", ENTRIES, "back"),
        step("select", MEMORY, "exit"),
      ],
    );

    const lists = prompts(session, ENTRIES);
    const expected = [
      [],
      ["--kind", "constraint,decision"],
      ["--all"],
      ["--task", task],
      ["--path", "docs/**"],
      ["--path", "docs/**", "--kind", "fact,gotcha", "--all", "--task", task],
    ];
    expect(lists).toHaveLength(expected.length);
    for (const [index, flags] of expected.entries()) {
      const offered = entryIds(lists[index]);
      expect(offered.toSorted(), flags.join(" ")).toEqual((await listedIds(repo, flags)).toSorted());
      const statuses = statusesIn(lists[index]).map((hint) => hint.split(",")[0]);
      expect(statuses).toEqual(statuses.toSorted((a, b) => (a === b ? 0 : a === "active" ? -1 : 1)));
    }
    expect(entryIds(lists[2])).toContain("gotcha-archived");
    expect(entryIds(lists[5])).toEqual(["fact-new", "fact-archived"]);
  });

  test("search shows the matches of ari memory --search under the same filters, and an empty answer returns", async () => {
    await seeded();

    const session = await inTerminalSteps(
      repo,
      ["memory", "--browse"],
      [
        step("select", MEMORY, "search"),
        step("text", "Search knowledge for", "builds cache"),
        step("select", 'Matches for "builds cache"', "back"),
        step("select", MEMORY, "knowledge"),
        step("select", ENTRIES, "filter"),
        step("select", FILTER, "status"),
        step("select", "Entries to show", "all"),
        step("select", FILTER, "kinds"),
        step("multiselect", "Kinds to show", ["fact"]),
        step("select", FILTER, "back"),
        step("select", ENTRIES, "back"),
        step("select", MEMORY, "search"),
        step("text", "Search knowledge for", "builds cache"),
        step("select", 'Matches for "builds cache"', CANCEL),
        step("select", MEMORY, "search"),
        step("text", "Search knowledge for", ""),
        step("select", MEMORY, "exit"),
      ],
    );

    const [plain, filtered] = prompts(session, 'Matches for "builds cache"');
    expect(entryIds(plain)).toEqual(await searchedIds(repo, ["builds", "cache"]));
    expect(entryIds(filtered)).toEqual(await searchedIds(repo, ["builds", "cache", "--all", "--kind", "fact"]));
    expect(entryIds(filtered)).toContain("fact-archived");
    expect(plain?.options[0]?.hint).toMatch(/^score \d/);
  });

  test("an entry's note is the text of ari memory <id>, and stored control characters reach the terminal escaped", async () => {
    await seeded();
    writeEntry(repo, { id: "hidden-entry", kind: "constraint", sources: [`task${CR}injected`], text: HIDDEN_TEXT });

    const session = await inTerminalSteps(
      repo,
      ["memory", "--browse"],
      [
        step("select", MEMORY, "knowledge"),
        step("select", ENTRIES, "entry:hidden-entry"),
        step("select", "Entry hidden-entry", "back"),
        step("select", ENTRIES, "entry:fact-old"),
        step("select", "Entry fact-old", CANCEL),
        step("select", ENTRIES, "back"),
        step("select", MEMORY, "exit"),
      ],
    );

    const [hidden, plain] = notes(session);
    const shown = await stdoutOf(repo, ["memory", "hidden-entry"]);
    expect(hidden).toEqual({ text: shown, title: "hidden-entry", type: "note" });
    expect(plain?.text).toBe(await stdoutOf(repo, ["memory", "fact-old"]));
    const option = prompts(session, ENTRIES)[0]?.options.find((item) => item.value === "entry:hidden-entry");
    const recorded = `${option?.label} ${option?.hint}`;
    for (const text of [shown, recorded]) {
      expect(withoutRaw(text, [ESC, BEL, RLO, CR]), text).toBe(true);
      for (const escaped of Object.values(ESCAPES)) expect(text).toContain(escaped);
    }
    const json = await ariJson<{ entry: { text: string; sources: string[] } }>(repo, ["memory", "hidden-entry"]);
    expect(json.entry).toMatchObject({ sources: [`task${CR}injected`], text: HIDDEN_TEXT });
  });

  test("the entry list and the search lines escape stored control characters", async () => {
    await seeded();
    writeEntry(repo, { id: "hidden-entry", kind: "constraint", text: HIDDEN_TEXT });

    for (const args of [["memory"], ["memory", "--all"], ["memory", "--search", "reversed"]]) {
      const text = await stdoutOf(repo, args);
      expect(text, args.join(" ")).toContain("hidden-entry");
      expect(withoutRaw(text, [ESC, BEL, RLO]), text).toBe(true);
      for (const escaped of [ESCAPES.esc, ESCAPES.bel, ESCAPES.rlo]) expect(text, args.join(" ")).toContain(escaped);
    }
  });

  test("an unreadable knowledge file disables the knowledge option with an escaped unreadable: hint", async () => {
    writeEntry(repo, { created: `2026-01-01${ESC}[31m`, id: "broken-entry", text: "A broken entry." });
    const listing = await ariJson<Listed | { error: unknown }>(repo, ["memory"]);
    expect(listing).toHaveProperty("error");

    const session = await inTerminalSteps(repo, ["memory", "--browse"], [step("select", MEMORY, CANCEL)]);

    const knowledge = prompts(session, MEMORY)[0]?.options.find((option) => option.value === "knowledge");
    expect(knowledge?.disabled).toBe(true);
    expect(knowledge?.hint).toStartWith("unreadable:");
    expect(knowledge?.hint).toContain(ESCAPES.esc);
    expect(knowledge?.hint).not.toContain(ESC);
    expect(session.exitCode).toBe(0);
  });
});
