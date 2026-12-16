import { describe, expect, test } from "bun:test";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { addEntries, ari, ariJson, configure, entry, statuses } from "./helpers";

type Cluster = { ids: string[]; similarity: number; differences?: string[] };
type Archived = { id: string; reason: string; supersededBy: string | null };
type Report = { archived: Archived[]; candidates: { clusters: Cluster[] } };

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function pass(...extra: string[]): Report {
  const run = ariJson<Report>(repo, "memory", "--sleep", ...extra);
  expect(run.exitCode, run.stderr).toBe(0);
  return run.data;
}

function seedReviewReproduction(): void {
  addEntries(
    repo,
    entry({
      created: "2026-01-01",
      id: "port-old",
      text: "The CI Postgres service for the integration suite listens on port 5432 and needs the ci user.",
    }),
    entry({
      created: "2026-11-01",
      id: "port-new",
      text: "The CI Postgres service for the integration suite listens on port 6543 and needs the ci user.",
    }),
    entry({
      created: "2026-01-01",
      id: "mock-do",
      kind: "gotcha",
      scope: ["packages/hydra/**"],
      text: "In the hydra integration tests, do mock the GitHub API client, because the fixtures expect canned runner payloads.",
    }),
    entry({
      created: "2026-02-01",
      id: "mock-dont",
      kind: "gotcha",
      scope: ["packages/hydra/**"],
      text: "In the hydra integration tests, do not mock the GitHub API client, because the fixtures expect canned runner payloads.",
    }),
    entry({
      created: "2026-01-01",
      id: "scope-a",
      kind: "gotcha",
      scope: ["packages/sisyphus/**"],
      text: "Tests here need a real git binary on PATH and a throwaway repository fixture per test.",
    }),
    entry({
      created: "2026-03-01",
      id: "scope-b",
      kind: "gotcha",
      scope: ["packages/atlas/**"],
      text: "Tests here need a real git binary on PATH and a throwaway repository fixture per test.",
    }),
  );
}

describe("sleep deduplication", () => {
  test("keeps a negated rule, the same rule for another scope and a fact about another port, and names how each pair differs", () => {
    seedReviewReproduction();

    const report = pass();

    expect(report.archived).toEqual([]);
    expect(statuses(repo)).toEqual([
      ["mock-do", "active", null],
      ["mock-dont", "active", null],
      ["port-new", "active", null],
      ["port-old", "active", null],
      ["scope-a", "active", null],
      ["scope-b", "active", null],
    ]);
    expect(report.candidates.clusters).toEqual([
      { differences: ["negation"], ids: ["mock-do", "mock-dont"], similarity: expect.any(Number) },
      { differences: ["numbers"], ids: ["port-new", "port-old"], similarity: expect.any(Number) },
      { differences: ["scope"], ids: ["scope-a", "scope-b"], similarity: 1 },
    ]);

    const text = ari(repo, "memory", "--sleep", "--dry-run");
    expect(text.exitCode, text.stderr).toBe(0);
    expect(text.stdout).toMatch(/^ {2}merge\? mock-do, mock-dont \(similarity 0\.\d+; differs in negation\)$/m);
    expect(text.stdout).toMatch(/^ {2}merge\? port-new, port-old \(similarity 0\.\d+; differs in numbers\)$/m);
    expect(text.stdout).toMatch(/^ {2}merge\? scope-a, scope-b \(similarity 1; differs in scope\)$/m);
  });

  test("archives the newer of two entries with the same kind, normalised text and scope set, whatever the glob order", () => {
    addEntries(
      repo,
      entry({
        created: "2026-01-01",
        id: "lint-a",
        scope: ["src/**", "docs/**"],
        text: "Biome formats every staged file.",
      }),
      entry({
        created: "2026-02-01",
        id: "lint-b",
        scope: ["docs/**", "src/**"],
        text: "biome  formats every STAGED file.",
      }),
      entry({
        created: "2026-02-01",
        id: "lint-pattern",
        kind: "pattern",
        scope: ["src/**", "docs/**"],
        text: "Biome formats every staged file.",
      }),
      entry({ created: "2026-01-01", id: "rule-a", kind: "constraint", text: "Never publish by hand." }),
      entry({ created: "2026-02-01", id: "rule-b", kind: "constraint", text: "never  publish by HAND." }),
    );

    const report = pass();

    expect(report.archived).toEqual([{ id: "lint-b", reason: "duplicate", supersededBy: "lint-a" }]);
    expect(statuses(repo)).toEqual([
      ["lint-a", "active", null],
      ["lint-b", "archived", "lint-a"],
      ["lint-pattern", "active", null],
      ["rule-a", "active", null],
      ["rule-b", "active", null],
    ]);
  });

  test("leaves a near duplicate active as a merge candidate without a differences key when nothing risky differs", () => {
    addEntries(
      repo,
      entry({ created: "2026-01-01", id: "a-typo-1", text: "Don’t run the release workflow by hand on a weekday." }),
      entry({ created: "2026-02-01", id: "a-typo-2", text: "Don't run the release workflow by hand on a weekday!" }),
      entry({ created: "2026-01-01", id: "b-cannot-1", text: "The build runner cannot reach the package cache." }),
      entry({ created: "2026-02-01", id: "b-cannot-2", text: "The build runner can reach the package cache." }),
      entry({
        created: "2026-01-01",
        id: "c-twice-1",
        text: "Do not mock the clock and do not mock the network in replay tests.",
      }),
      entry({
        created: "2026-02-01",
        id: "c-twice-2",
        text: "Do not mock the clock and do mock the network in replay tests.",
      }),
      entry({ created: "2026-01-01", id: "d-npm-1", text: "Releases need npm 11 on the macOS runner." }),
      entry({
        created: "2026-02-01",
        id: "d-npm-2",
        scope: ["tools/**"],
        text: "Releases need npm 11 on the macOS runners.",
      }),
      entry({ created: "2026-03-01", id: "d-npm-3", text: "Releases need npm 12 on the macOS runner." }),
    );

    const report = pass();

    expect(report.archived).toEqual([]);
    const clusters = report.candidates.clusters;
    expect(clusters.map((cluster) => [cluster.ids, cluster.differences])).toEqual([
      [["a-typo-1", "a-typo-2"], undefined],
      [["b-cannot-1", "b-cannot-2"], ["negation"]],
      [["c-twice-1", "c-twice-2"], ["negation"]],
      [
        ["d-npm-1", "d-npm-2", "d-npm-3"],
        ["numbers", "scope"],
      ],
    ]);
    expect(Object.keys(clusters[0] ?? {}).sort()).toEqual(["ids", "similarity"]);
    const text = ari(repo, "memory", "--sleep", "--dry-run").stdout;
    expect(text).toMatch(/^ {2}merge\? a-typo-1, a-typo-2 \(similarity 0\.\d+\)$/m);
    expect(text).toMatch(/^ {2}merge\? d-npm-1, d-npm-2, d-npm-3 \(similarity 0\.\d+; differs in numbers, scope\)$/m);
  });

  test("reads a contraction and cannot as the not they hold, so only another negation word or count is named", () => {
    addEntries(
      repo,
      entry({ created: "2026-01-01", id: "a-not-1", text: "Do not mock the clock in the replay tests." }),
      entry({ created: "2026-02-01", id: "a-not-2", text: "Don't mock the clock in the replay tests." }),
      entry({ created: "2026-01-01", id: "b-cant-1", text: "The runner cannot reach the cache on a cold start." }),
      entry({ created: "2026-02-01", id: "b-cant-2", text: "The runner can’t reach the cache on a cold start." }),
      entry({ created: "2026-01-01", id: "c-never-1", text: "Never retry the publish step after a failure." }),
      entry({ created: "2026-02-01", id: "c-never-2", text: "Do not retry the publish step after a failure." }),
    );

    const report = pass();

    expect(report.archived).toEqual([]);
    expect(report.candidates.clusters.map((cluster) => [cluster.ids, cluster.differences])).toEqual([
      [["a-not-1", "a-not-2"], undefined],
      [["b-cant-1", "b-cant-2"], undefined],
      [["c-never-1", "c-never-2"], ["negation"]],
    ]);
  });

  test("keeps knowledge.duplicateSimilarity accepted without letting it archive anything that is not exact", () => {
    configure(repo, { duplicateSimilarity: 0.5, mergeSimilarity: 0.5 });
    addEntries(
      repo,
      entry({ created: "2026-01-01", id: "bun-a", text: "The build uses Bun 1.4." }),
      entry({ created: "2026-02-01", id: "bun-b", text: "The build uses Bun 1.4" }),
      entry({ created: "2026-03-01", id: "bun-c", text: "the build uses bun 1.4." }),
    );

    const report = pass();

    expect(report.archived).toEqual([{ id: "bun-c", reason: "duplicate", supersededBy: "bun-a" }]);
    expect(statuses(repo)).toEqual([
      ["bun-a", "active", null],
      ["bun-b", "active", null],
      ["bun-c", "archived", "bun-a"],
    ]);
    expect(report.candidates.clusters).toEqual([{ ids: ["bun-a", "bun-b"], similarity: expect.any(Number) }]);
  });
});
