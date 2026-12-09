import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { until } from "@r5n/cli-core/testing";
import type { TaskRecord } from "../../src/domain/types";
import { ari, expectOk, spawnAri, startedTask } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { contractText } from "../helpers/tasks";

const repo = perTestRepo(() => seededRepo({ "src/app.txt": "v1\n" }));

test.each<[string, (id: string) => string[], number, (record: TaskRecord) => unknown, unknown]>([
  [
    "a note",
    () => ["note", "Keep this note"],
    0,
    (record) => [record.status, record.notes.map((note) => note.text)],
    ["done", ["Keep this note"]],
  ],
  [
    "a block",
    (id) => ["task", id, "--block", "Which API?"],
    1,
    (record) => [record.status, record.evidence.length],
    ["blocked", 0],
  ],
])("ari done keeps %s written while its gates run", async (_name, command, doneExit, view, expected) => {
  const started = join(repo.parent, "started");
  const release = join(repo.parent, "release");
  const id = await startedTask(repo, {
    checks: { works: { run: `touch '${started}'; while [ ! -f '${release}' ]; do sleep 0.02; done` } },
    criteria: [{ checks: ["works"], id: "AC-1", text: "The change is done" }],
    scope: ["src/**"],
    title: "Race the record",
  });
  const done = spawnAri(repo, ["done"]);
  await until(() => existsSync(started), "the check to start");

  const concurrent = await ari(repo, command(id));
  writeFileSync(release, "");
  const [exitCode, stderr] = await Promise.all([done.exited, new Response(done.stderr).text()]);

  expect(concurrent.exitCode).toBe(0);
  expect(exitCode).toBe(doneExit);
  if (doneExit !== 0) expect(stderr).toContain(`Task "${id}" changed while its gates ran`);
  expect(view(JSON.parse(repo.read(`.ari/tasks/${id}.json`)) as TaskRecord)).toEqual(expected);
});

async function readiedTask(title: string, area: string): Promise<string> {
  const created = JSON.parse((await ari(repo, ["task", "--new", title, "--json"])).stdout) as {
    id: string;
    contractPath: string;
  };
  repo.write(
    created.contractPath,
    contractText({
      checks: { works: { run: `test -f src/${area}.txt` } },
      criteria: [{ checks: ["works"], id: "AC-1", text: "The change is done" }],
      scope: ["src/**"],
      title,
    }),
  );
  await repo.commitAll(`contract ${created.id}`);
  await expectOk(repo, ["task", created.id, "--ready"]);
  await repo.commitAll(`ready ${created.id}`);
  return created.id;
}

function pointedTask(state: string): string | null {
  const path = join(state, "active.json");
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as { task: string }).task : null;
}

describe("starting tasks at the same time", () => {
  test("two worktrees cannot both take one task", async () => {
    const id = await readiedTask("Share the task", "shared");
    const linked = join(repo.parent, "linked");
    await repo.git("worktree", "add", "--quiet", "-b", "linked", linked);

    const results = await Promise.all(
      [repo.root, linked].map((cwd) => ari(repo, ["task", id, "--start", "--json"], { cwd })),
    );

    expect(results.map((result) => result.exitCode).sort()).toEqual([0, 1]);
    expect(results.find((result) => result.exitCode === 1)?.stdout).toContain(
      `Task \\"${id}\\" is already held by the worktree at`,
    );
    const states = [join(repo.root, ".git", "ari"), join(repo.root, ".git", "worktrees", "linked", "ari")];
    expect(states.map(pointedTask).filter((task) => task === id)).toHaveLength(1);
  });

  test("one worktree takes only one of two tasks", async () => {
    const alpha = await readiedTask("Alpha task", "alpha");
    const beta = await readiedTask("Beta task", "beta");

    const results = await Promise.all([alpha, beta].map((id) => ari(repo, ["task", id, "--start", "--json"])));

    expect(results.map((result) => result.exitCode).sort()).toEqual([0, 1]);
    const started = results[0]?.exitCode === 0 ? alpha : beta;
    const refused = started === alpha ? beta : alpha;
    expect(results.find((result) => result.exitCode === 1)?.stdout).toContain(
      `Task \\"${started}\\" is already active in this worktree; one task runs per worktree`,
    );
    expect(pointedTask(join(repo.root, ".git", "ari"))).toBe(started);
    const status = (id: string): string => (JSON.parse(repo.read(`.ari/tasks/${id}.json`)) as TaskRecord).status;
    expect([status(started), status(refused)]).toEqual(["active", "ready"]);
  });
});
