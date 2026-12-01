import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { newRecord } from "../../src/domain/record";
import { contractFile, listProjectPacks, recordFile, stateDirectory, writeRecord } from "../../src/services/store";
import { createTask, listTasks, next } from "../../src/services/workflow";
import { createRepo, type TestRepo } from "../helpers/git-repo";
import { clock } from "../helpers/tasks";

const HOTFIX_PACK = [
  "name: hotfix",
  "description: Smallest safe fix",
  "stages:",
  "  - name: fix",
  "    instruction: Fix {id}.",
  "    gates:",
  "      - { kind: scope }",
  "",
].join("\n");

const MAX_FILE_NAME_BYTES = 255;
const WRITERS = 4;
const ROUNDS = 20;

let repo: TestRepo;

beforeEach(async () => {
  repo = await createRepo();
});

afterEach(() => {
  repo.dispose();
});

describe("store", () => {
  test("refuses every command before ari init", async () => {
    const bare = await createRepo({ initialise: false });
    try {
      const pending = next(bare.root);
      await expect(pending).rejects.toThrow("Ariadne is not initialised in this repository");
    } finally {
      bare.dispose();
    }
  });

  test("writes task records with sorted keys and two-space indentation and leaves no temporary files", async () => {
    await createTask(repo.root, "Write the parser", { clock });

    const text = repo.read(recordFile("write-the-parser"));

    expect(text.startsWith('{\n  "approvals": [],\n  "attempts": 0,\n  "base": null,\n')).toBe(true);
    expect(text.endsWith("}\n")).toBe(true);
    expect(readdirSync(join(repo.root, ".ari", "tasks")).sort()).toEqual([
      "write-the-parser.json",
      "write-the-parser.md",
    ]);
  });

  test("writes a record whose file name is at the file-name limit", async () => {
    const id = "a".repeat(MAX_FILE_NAME_BYTES - ".json".length);

    writeRecord(repo.root, newRecord(id, clock()));

    expect(readdirSync(join(repo.root, ".ari", "tasks"))).toEqual([`${id}.json`]);
  });

  test("keeps every update of processes that write one record at once after a dead process locked it", async () => {
    const id = "race-the-record";
    await createTask(repo.root, "Race the record", { clock });
    const state = await stateDirectory(repo.root);
    repo.write(`.git/ari/locks/${id}.lock`, `${Bun.spawnSync(["true"]).pid}`);
    const script = `
      import { updateRecord } from ${JSON.stringify(Bun.resolveSync("../../src/services/store", import.meta.dir))};
      const [root, state, id] = process.argv.slice(1);
      for (let round = 0; round < ${ROUNDS}; round++) {
        updateRecord(root, state, id, (record) => ({ ...record, attempts: record.attempts + 1 }));
      }
    `;

    const writers = Array.from({ length: WRITERS }, () =>
      Bun.spawn([process.execPath, "-e", script, repo.root, state, id], { env: repo.env, stderr: "inherit" }),
    );
    const exitCodes = await Promise.all(writers.map((writer) => writer.exited));

    expect(exitCodes).toEqual(writers.map(() => 0));
    expect(JSON.parse(repo.read(recordFile(id)))).toMatchObject({ attempts: WRITERS * ROUNDS });
  });

  test("lists tasks sorted by id and de-duplicates ids", async () => {
    await createTask(repo.root, "Zebra crossing", { clock });
    await createTask(repo.root, "Apple pie", { clock });
    await createTask(repo.root, "Apple pie", { clock });

    const ids = (await listTasks(repo.root)).tasks.map((task) => task.contract.id);

    expect(ids).toEqual(["apple-pie", "apple-pie-2", "zebra-crossing"]);
  });

  test("a new task reuses an untouched record without a contract and never replaces a started one", async () => {
    const orphan = async (title: string): Promise<string> => {
      const { id } = await createTask(repo.root, title, { clock });
      rmSync(join(repo.root, contractFile(id)));
      return id;
    };
    const untouched = await orphan("Untouched draft");
    const started = await orphan("Started task");
    const unreadable = await orphan("Unreadable record");
    repo.write(recordFile(started), repo.read(recordFile(started)).replace('"status": "draft"', '"status": "active"'));
    repo.write(recordFile(unreadable), "{");
    const before = [started, unreadable].map((id) => repo.read(recordFile(id)));

    const created = [];
    for (const title of ["Untouched draft", "Started task", "Unreadable record"]) {
      created.push((await createTask(repo.root, title, { clock })).id);
    }

    expect(created).toEqual([untouched, `${started}-2`, `${unreadable}-2`]);
    expect([started, unreadable].map((id) => repo.read(recordFile(id)))).toEqual(before);
  });

  test("reports a hand-edited task record with the invalid field instead of listing it", async () => {
    await createTask(repo.root, "Edited record", { clock });
    const file = recordFile("edited-record");
    repo.write(file, repo.read(file).replace('"status": "draft"', '"status": "finished"'));

    expect(await listTasks(repo.root)).toEqual({
      invalid: [
        {
          hint: "Restore .ari/tasks/edited-record.json from git; only ari writes it",
          id: "edited-record",
          problem: 'Invalid task record "edited-record": status must be one of draft, ready, active, blocked, done',
        },
      ],
      tasks: [],
    });
  });

  test("a create that cannot write the record leaves no contract behind", async () => {
    mkdirSync(join(repo.root, recordFile("write-the-parser"), "blocker"), { recursive: true });

    await expect(createTask(repo.root, "Write the parser", { clock })).rejects.toThrow();

    expect(existsSync(join(repo.root, contractFile("write-the-parser")))).toBe(false);
    expect(await next(repo.root)).toMatchObject({ action: "new" });
  });

  test("loads project packs and rejects a pack whose name differs from its file", () => {
    repo.write(".ari/packs/hotfix.yaml", HOTFIX_PACK);
    expect(listProjectPacks(repo.root).map((pack) => pack.name)).toEqual(["hotfix"]);

    repo.write(".ari/packs/urgent.yaml", HOTFIX_PACK);
    expect(() => listProjectPacks(repo.root)).toThrow('.ari/packs/urgent.yaml declares the pack "hotfix"');
  });
});
