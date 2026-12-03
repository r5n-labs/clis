import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { until } from "@r5n/cli-core/testing";
import type { TaskRecord } from "../../src/domain/types";
import { ari, spawnAri, startedTask } from "../helpers/cli";
import { createRepo, type TestRepo } from "../helpers/git-repo";

let repo: TestRepo;

beforeEach(async () => {
  repo = await createRepo();
  repo.write("src/app.txt", "v1\n");
  await repo.commitAll("base");
});

afterEach(() => {
  repo.dispose();
});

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
    (id) => ["block", id, "--reason", "Which API?"],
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
