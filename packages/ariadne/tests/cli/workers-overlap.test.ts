import { describe, expect, test } from "bun:test";
import { globsMeet, prefixesMeet, staticPrefix, tasksConflict } from "../../src/domain/run-overlap";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { type QueueReport, readyTasks, taskOf } from "../helpers/run-queue";
import type { ContractFields } from "../helpers/tasks";
import {
  finished,
  indexOf,
  overlapped,
  PAUSE_SECONDS,
  sawEachOther,
  startWorkers,
  workersAgent,
} from "../helpers/workers";

type Pair = { name: string; first: TaskShape; second: TaskShape };
type TaskShape = { id: string; scope: string[]; lock?: string[]; file: string };

const WORKERS = "3";
const RUN_TIMEOUT_MS = 120_000;
const SERIAL_PAIRS: Pair[] = [
  {
    first: { file: "src/one.txt", id: "p1", scope: ["src/**"] },
    name: "a directory scope and a file inside it",
    second: { file: "src/a.ts", id: "p2", scope: ["src/a.ts"] },
  },
  {
    first: { file: "docs/d.txt", id: "p1", lock: ["lib/keep.txt"], scope: ["docs/**"] },
    name: "a scope and another task's lock",
    second: { file: "lib/new.txt", id: "p2", scope: ["lib/**"] },
  },
  {
    first: { file: "pkg/a/one.ts", id: "p1", scope: ["pkg/a/*.ts"] },
    name: "a wildcard file name and a directory below its prefix",
    second: { file: "pkg/a/b/two.txt", id: "p2", scope: ["pkg/a/b/**"] },
  },
  {
    first: { file: "x/one.txt", id: "p1", scope: ["x/**"] },
    name: "a brace glob, whose prefix is empty",
    second: { file: "y/two.txt", id: "p2", scope: ["{x,y}/**"] },
  },
];
const SHARED_LOCK: Pair = {
  first: { file: "left/l.txt", id: "p1", lock: ["shared.txt"], scope: ["left/**"] },
  name: "disjoint scopes that lock the same file",
  second: { file: "right/r.txt", id: "p2", lock: ["shared.txt"], scope: ["right/**"] },
};

const repo = perTestRepo(() =>
  seededRepo({ "README.md": "# fixture\n", "lib/keep.txt": "keep\n", "shared.txt": "shared\n" }),
);

function contract(shape: TaskShape): ContractFields {
  return {
    checks: { exists: { run: `ls ${shape.file}` } },
    criteria: [{ checks: ["exists"], id: "AC-1", text: `${shape.file} exists` }],
    lock: shape.lock ?? [],
    pack: "basic",
    scope: shape.scope,
    title: shape.id,
  };
}

function agentFor(pair: Pair, wait: boolean): void {
  const writes = [pair.first, pair.second].map((shape) => `  ${shape.id}) f=${shape.file} ;;`).join("\n");
  const waits = wait ? 'case "$id" in p1) await_start p2 ;; p2) await_start p1 ;; esac' : `sleep ${PAUSE_SECONDS}`;
  workersAgent(
    repo,
    ["started", 'case "$id" in', writes, "esac", 'mkdir -p "$(dirname "$f")" && echo done > "$f"', waits, "ended"].join(
      "\n",
    ),
  );
}

async function runPair(pair: Pair, wait: boolean): Promise<QueueReport> {
  agentFor(pair, wait);
  await repo.commitAll("agent");
  await readyTasks(repo, [contract(pair.first), contract(pair.second)]);
  const result = await finished(startWorkers(repo, ["--workers", WORKERS, "--json"]));
  expect(result.exitCode).toBe(0);
  const report = JSON.parse(result.stdout) as QueueReport;
  expect(taskOf(report, "p1").outcome).toBe("integrated");
  expect(taskOf(report, "p2").outcome).toBe("integrated");
  return report;
}

describe("the overlap rule", () => {
  test("takes the static prefix of a glob up to its first wildcard segment", () => {
    expect(
      ["src/**", "src/a.ts", "pkg/a/*.ts", "**/*.ts", "{x,y}/**", "lit/\\*/**", "a/b?/c", "a/[bc]/d"].map(staticPrefix),
    ).toEqual(["src", "src/a.ts", "pkg/a", "", "", "lit/*", "a", "a"]);
  });

  test("meets prefixes that are equal, empty or a parent path of the other", () => {
    const table: [string, string, boolean][] = [
      ["src", "src/a.ts", true],
      ["src/a.ts", "src/a.ts.bak", false],
      ["docs", "lib", false],
      ["", "anything/at/all", true],
      ["pkg/a", "pkg/a", true],
      ["pkg/a", "pkg/ab", false],
    ];
    for (const [left, right, meets] of table) {
      expect([left, right, prefixesMeet(left, right)]).toEqual([left, right, meets]);
      expect([right, left, prefixesMeet(right, left)]).toEqual([right, left, meets]);
    }
    expect(globsMeet("x/**", "{x,y}/**")).toBe(true);
    expect(globsMeet("pkg/a/*.ts", "pkg/a/b/**")).toBe(true);
  });

  test("counts a scope against scopes and locks, never two locks, and ignores .ari/", () => {
    const task = (scope: string[], lock: string[] = []) => ({ lock, scope });
    expect(tasksConflict(task(["lib/**"]), task(["docs/**"], ["lib/keep.txt"]))).toBe(true);
    expect(tasksConflict(task(["docs/**"], ["lib/keep.txt"]), task(["lib/**"]))).toBe(true);
    expect(tasksConflict(task(["left/**"], ["shared.txt"]), task(["right/**"], ["shared.txt"]))).toBe(false);
    expect(tasksConflict(task(["a/**", ".ari/designs/a.md"]), task(["b/**", ".ari/**"]))).toBe(false);
    expect(tasksConflict(task(["**/*.ts"]), task(["b/**"]))).toBe(true);
  });
});

describe("ari run --all --workers 3 with overlapping tasks", () => {
  for (const pair of SERIAL_PAIRS) {
    test(
      `never runs ${pair.name} at once and starts them in queue order`,
      async () => {
        await runPair(pair, false);

        expect(overlapped(repo, "p1", "p2")).toBe(false);
        expect(indexOf(repo, "start", "p1")).toBeLessThan(indexOf(repo, "start", "p2"));
      },
      RUN_TIMEOUT_MS,
    );
  }

  test(
    `runs ${SHARED_LOCK.name} at once`,
    async () => {
      await runPair(SHARED_LOCK, true);

      expect(sawEachOther(repo, "p1", "p2")).toBe(true);
    },
    RUN_TIMEOUT_MS,
  );
});
