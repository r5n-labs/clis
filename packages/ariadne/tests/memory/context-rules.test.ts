import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { KnowledgeEntry } from "../../src/domain/types";
import { buildContext, type ContextPack } from "../../src/services/context";
import { CONFIG_PATH } from "../../src/services/store";
import { ariJson, startedTask } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { addEntries, entry } from "./helpers";

type Listing = { entries: { id: string }[] };
type SleepReport = { candidates: { decisions: { ids: [string, string] }[] } };

const FULL_BUDGET = 1_000_000;
const SHOWN_IDS = 10;
const DENSE_WINDOW = 48;
const SAMPLES = 40;
const PAD = " Lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor.".repeat(12);
const GLOBAL_COUNT = 30;
const SCOPED_RULE = "zz-src-rule";
const RELEVANT_RULE = "zz-relevant-rule";
const READ_HINT = "read one with 'ari memory <id>'";
const SHORT_ID_RULES = 4;
const LONG_ID_RULES = 12;
const LONG_ID_STEM = "unscoped-rule-with-an-identifier-long-enough-to-matter";

const repo = perTestRepo(() =>
  seededRepo({
    "README.md": "# fixture\n",
    "other/x.txt": "x\n",
    "src/app.txt": "v1\n",
    "src/old/a.test.ts": "1\n",
    "src/old/a.ts": "1\n",
  }),
);

const globalRules = Array.from({ length: GLOBAL_COUNT }, (_, index) =>
  entry({
    id: `aa-global-rule-${String(index).padStart(2, "0")}`,
    kind: "constraint",
    text: `Global constraint ${index}.${PAD}`,
  }),
);

const contextEntries: KnowledgeEntry[] = [
  ...globalRules,
  entry({
    id: SCOPED_RULE,
    kind: "constraint",
    scope: ["src/app.txt"],
    text: `Never change the first line of src/app.txt; parsers depend on it.${PAD}`,
  }),
  entry({ id: RELEVANT_RULE, kind: "constraint", text: `The header line of the app file names the version.${PAD}` }),
  entry({ id: "unrelated-gotcha", kind: "gotcha", scope: ["other/**"], text: "Bananas ripen faster near apples." }),
  entry({
    id: "docs-gotcha",
    kind: "gotcha",
    scope: ["docs/**"],
    text: "The docs site build breaks when a heading has no text.",
  }),
  entry({ id: "other-parser", scope: ["other/**"], text: "The app parser in other/ reads the first line." }),
  entry({
    id: "docs-headings",
    kind: "gotcha",
    scope: ["docs/**"],
    text: "Headings must not be empty; don't skip levels.",
  }),
  entry({ id: "ci-fact", text: "CI caches the bun install." }),
];

async function contextTask(): Promise<string> {
  addEntries(repo, ...contextEntries);
  await repo.commitAll("knowledge");
  return startedTask(repo, {
    checks: { works: { run: "true" } },
    criteria: [
      { checks: ["works"], id: "AC-1", text: "Edit the app file first line; it must keep the version, don't drop it" },
    ],
    scope: ["src/**"],
    title: "Change app first line",
  });
}

async function featureTask(): Promise<string> {
  return startedTask(repo, {
    checks: { works: { run: "true" } },
    criteria: [{ checks: ["works"], id: "AC-1", text: "Feature works" }],
    scope: ["src/feature/**"],
    title: "Add feature module",
  });
}

async function smallTask(): Promise<string> {
  return startedTask(repo, {
    checks: { works: { run: "true" } },
    criteria: [{ checks: ["works"], id: "AC-1", text: "Works" }],
    scope: ["src/**"],
    title: "Small",
  });
}

function withoutJournalTail(): void {
  const config = JSON.parse(repo.read(CONFIG_PATH)) as { context: { journalTail: number } };
  config.context.journalTail = 0;
  repo.write(CONFIG_PATH, JSON.stringify(config));
}

function sectionText(pack: ContextPack, name: string): string {
  return pack.sections.find((section) => section.name === name)?.text ?? "";
}

function rankedRules(): string[] {
  return [SCOPED_RULE, RELEVANT_RULE, ...globalRules.map((rule) => rule.id).sort()];
}

function sweepBudgets(minimal: number, full: number): number[] {
  const step = Math.max(1, Math.ceil(full / SAMPLES));
  const sampled = Array.from({ length: Math.ceil(full / step) + 1 }, (_, index) => Math.min(full, 1 + index * step));
  const dense = Array.from({ length: 2 * DENSE_WINDOW + 1 }, (_, index) => minimal - DENSE_WINDOW + index);
  return [...new Set([...sampled, ...dense, full - 1, full])].filter((budget) => budget >= 1).sort((a, b) => a - b);
}

describe("rules for a directory without files", () => {
  test("the pack and --path count a rule scoped src/**/*.ts for a task scoped src/feature/**", async () => {
    addEntries(
      repo,
      entry({ id: "new-code-rule", kind: "constraint", scope: ["src/**/*.ts"], text: "Source files export names." }),
      entry({ id: "tests-no-db-mocks", kind: "constraint", scope: ["src/**/*.test.ts"], text: "Tests never mock." }),
      entry({ id: "docs-rule", kind: "constraint", scope: ["docs/**"], text: "Docs use British English." }),
    );
    await repo.commitAll("knowledge");
    const id = await featureTask();

    const pack = await ariJson<ContextPack>(repo, ["context", id]);
    const listed = await ariJson<Listing>(repo, ["memory", "--kind", "constraint", "--path", "src/feature/**"]);

    expect(existsSync(join(repo.root, "src", "feature"))).toBe(false);
    expect(sectionText(pack, "rules")).toContain("new-code-rule");
    expect(sectionText(pack, "rules")).toContain("tests-no-db-mocks");
    expect(pack.knowledge).not.toContain("docs-rule");
    expect(listed.entries.map((item) => item.id).sort()).toEqual(["new-code-rule", "tests-no-db-mocks"]);
  });

  test("the sleep pass reports decisions that overlap only through a directory without files", async () => {
    addEntries(
      repo,
      entry({ id: "feature-decision", kind: "decision", scope: ["src/feature/**"], text: "Features own a folder." }),
      entry({ id: "ts-decision", kind: "decision", scope: ["src/**/*.ts"], text: "Sources are TypeScript." }),
      entry({ id: "docs-decision", kind: "decision", scope: ["docs/**"], text: "Docs are Markdown." }),
    );
    await repo.commitAll("knowledge");

    const report = await ariJson<SleepReport>(repo, ["memory", "--sleep", "--dry-run"]);

    expect(existsSync(join(repo.root, "src", "feature"))).toBe(false);
    expect(report.candidates.decisions).toEqual([{ ids: ["feature-decision", "ts-decision"] }]);
  });
});

describe("the rules section under budget pressure", () => {
  test("keeps the scoped and the relevant rules, names the left-out ones in rank order and leaves out only unscoped ones", async () => {
    const id = await contextTask();
    const full = await ariJson<ContextPack>(repo, ["context", id, "--budget", String(FULL_BUDGET)]);
    const budget = Math.floor(full.estimatedTokens / 2);

    const pack = await ariJson<ContextPack>(repo, ["context", id, "--budget", String(budget)]);

    const rules = pack.omitted.find((omission) => omission.section === "rules");
    const omittedIds = rules?.ids ?? [];
    const scopes = new Map(contextEntries.map((item) => [item.id, item.scope]));
    expect(pack.estimatedTokens).toBeLessThanOrEqual(budget);
    expect(pack.knowledge).toContain(SCOPED_RULE);
    expect(pack.knowledge).toContain(RELEVANT_RULE);
    expect(omittedIds.length).toBeGreaterThan(0);
    expect(rules?.count).toBe(omittedIds.length);
    expect(pack.omitted.filter((omission) => omission.section !== "rules" && "ids" in omission)).toEqual([]);
    expect(omittedIds).toEqual(rankedRules().filter((ruleId) => !pack.knowledge.includes(ruleId)));
    expect(omittedIds.every((ruleId) => scopes.get(ruleId)?.length === 0)).toBe(true);
    expect(pack.knowledge.filter((ruleId) => ruleId.startsWith("aa-global-rule-")).length).toBeGreaterThan(0);

    const footer = pack.text.split("\n").at(-1) ?? "";
    const shown = omittedIds
      .slice(0, SHOWN_IDS)
      .map((ruleId) => `\`${ruleId}\``)
      .join(", ");
    const more = omittedIds.length > SHOWN_IDS ? ` and ${omittedIds.length - SHOWN_IDS} more` : "";
    expect(footer).toContain(`${omittedIds.length} constraint or decision entries (${shown}${more}; ${READ_HINT})`);
    expect(footer).toMatch(new RegExp(`^_Omitted to fit the budget of ${budget} tokens: `));
  });
});

describe("the knowledge section", () => {
  test("drops out-of-scope entries without a content term and ranks the other out-of-scope ones last", async () => {
    const id = await contextTask();

    const pack = await ariJson<ContextPack>(repo, ["context", id, "--budget", String(FULL_BUDGET)]);

    expect(pack.omitted).toEqual([]);
    expect(pack.knowledge).not.toContain("unrelated-gotcha");
    expect(pack.knowledge).not.toContain("docs-gotcha");
    expect(pack.knowledge).not.toContain("docs-headings");
    expect(pack.knowledge).toContain("ci-fact");
    expect(pack.knowledge).toContain("other-parser");
    expect(pack.knowledge.indexOf("other-parser")).toBeGreaterThan(pack.knowledge.indexOf("ci-fact"));
    expect(sectionText(pack, "knowledge").indexOf("other-parser")).toBeGreaterThan(
      sectionText(pack, "knowledge").indexOf("ci-fact"),
    );
  });
});

describe("the budget bound", () => {
  test("keeps every budget from the minimal pack's size up and gives the minimal pack below it", async () => {
    const id = await contextTask();
    const build = (budget: number): Promise<ContextPack> => buildContext(repo.root, { budget, id, journal: false });
    const minimal = await build(1);
    const full = await build(FULL_BUDGET);
    expect(minimal.sections.map((section) => section.name)).toEqual(["task", "contract"]);
    expect(full.estimatedTokens).toBeGreaterThan(minimal.estimatedTokens);

    const misses: string[] = [];
    for (const budget of sweepBudgets(minimal.estimatedTokens, full.estimatedTokens)) {
      const pack = await build(budget);
      const names = pack.sections.map((section) => section.name).join(",");
      if (budget < minimal.estimatedTokens && names !== "task,contract") misses.push(`${budget}: ${names}`);
      if (budget < minimal.estimatedTokens && pack.text !== minimal.text) misses.push(`${budget}: another text`);
      if (budget >= minimal.estimatedTokens && pack.estimatedTokens > budget) {
        misses.push(`${budget}: ${pack.estimatedTokens} tokens`);
      }
    }

    expect(misses).toEqual([]);
  });

  test("reserves room for the longest left-out ids when shorter ids rank first", async () => {
    withoutJournalTail();
    const scoped = Array.from({ length: SHORT_ID_RULES }, (_, index) =>
      entry({ id: `s${index}`, kind: "constraint", scope: ["src/app.txt"], text: `Scoped rule ${index}.` }),
    );
    const unscoped = Array.from({ length: LONG_ID_RULES }, (_, index) =>
      entry({ id: `${LONG_ID_STEM}-${String(index).padStart(2, "0")}`, kind: "constraint", text: `Rule ${index}.` }),
    );
    addEntries(repo, ...scoped, ...unscoped);
    await repo.commitAll("knowledge");
    const id = await smallTask();
    const build = (budget: number): Promise<ContextPack> => buildContext(repo.root, { budget, id, journal: false });
    const minimal = await build(1);
    const full = await build(FULL_BUDGET);

    const misses: string[] = [];
    let longFooters = 0;
    for (let budget = minimal.estimatedTokens; budget <= full.estimatedTokens; budget++) {
      const pack = await build(budget);
      const left = pack.omitted.find((omission) => omission.section === "rules")?.ids ?? [];
      const shortKept = scoped.every((rule) => pack.knowledge.includes(rule.id));
      if (shortKept && left.length >= SHOWN_IDS) longFooters++;
      if (pack.estimatedTokens > budget) misses.push(`${budget}: ${pack.estimatedTokens} tokens`);
    }

    expect(longFooters).toBeGreaterThan(0);
    expect(misses).toEqual([]);
  });

  test("gives the pack at budget 1 below its size, and that pack is never larger than the whole pack", async () => {
    withoutJournalTail();
    addEntries(repo, entry({ id: "ci", text: "CI caches." }));
    await repo.commitAll("knowledge");
    const id = await smallTask();
    const build = (budget: number): Promise<ContextPack> => buildContext(repo.root, { budget, id, journal: false });
    const first = await build(1);
    const whole = await build(FULL_BUDGET);
    expect(whole.sections.map((section) => section.name)).toEqual(["task", "contract", "knowledge"]);
    expect(first.estimatedTokens).toBeLessThanOrEqual(whole.estimatedTokens);

    const misses: string[] = [];
    for (let budget = 1; budget <= whole.estimatedTokens; budget++) {
      const pack = await build(budget);
      if (budget < first.estimatedTokens && pack.text !== first.text) misses.push(`${budget}: another text`);
      if (budget >= first.estimatedTokens && pack.estimatedTokens > budget) {
        misses.push(`${budget}: ${pack.estimatedTokens} tokens`);
      }
    }

    expect(misses).toEqual([]);
  });
});
