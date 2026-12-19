import { describe, expect, test } from "bun:test";
import { ari, ariJson, expectOk } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import {
  CR,
  ESC,
  ESCAPES,
  finishActive,
  HIDDEN_LINE,
  HIDDEN_TEXT,
  RLO,
  seedTasks,
  TITLES,
  withoutRaw,
  writeEntry,
} from "../helpers/memory-browser";
import { recordContextIds } from "../memory/helpers";

type Row = Record<string, unknown> & { id: string; latest: string };
type Listing = { tasks: Row[]; invalid: { id: string; problem: string; hint: string }[] };
type Notes = {
  task: Record<string, unknown>;
  notes: { index: number; at: string; text: string; promoted: boolean }[];
  answers: { question: string | null; askedAt: string | null; answer: string | null; answeredAt: string | null }[];
  entries: { id: string; status: string }[];
  used: string[];
  snapshots: { id: string }[];
};
type Failure = { error: { _tag: string; message: string; hint: string } };

const ROW_KEYS = ["answers", "entries", "id", "latest", "notes", "pack", "status", "title", "unpromoted", "used"];
const NOTES_KEYS = ["answers", "entries", "notes", "snapshots", "task", "used"];
const TASK_KEYS = ["id", "pack", "scope", "status", "title"];

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n", "src/app.txt": "v1\n" }));

async function failure(args: readonly string[], exitCode: number): Promise<Failure["error"]> {
  const result = await ari(repo, [...args, "--json"]);
  expect(result.exitCode, `ari ${args.join(" ")}: ${result.stderr}`).toBe(exitCode);
  return (JSON.parse(result.stdout) as Failure).error;
}

describe("ari memory --notes", () => {
  test("lists every task with its counts, newest activity first, and the unreadable ones as ari task does", async () => {
    const tasks = await seedTasks(repo);
    repo.write(".ari/tasks/broken-task.md", "not a contract\n");

    const listing = await ariJson<Listing>(repo, ["memory", "--notes"]);

    expect(Object.keys(listing).sort()).toEqual(["invalid", "tasks"]);
    for (const row of listing.tasks) expect(Object.keys(row).sort()).toEqual(ROW_KEYS);
    expect(listing.tasks.map((row) => row.id)).toEqual([
      tasks.draft,
      tasks.ready,
      tasks.active,
      tasks.blocked,
      tasks.done,
    ]);
    const latest = listing.tasks.map((row) => row.latest);
    expect(latest).toEqual([...latest].sort().reverse());
    expect(listing.tasks.find((row) => row.id === tasks.blocked)).toMatchObject({
      answers: 2,
      entries: 1,
      notes: 2,
      status: "blocked",
      unpromoted: 1,
    });
    expect(listing.invalid).toEqual((await ariJson<Listing>(repo, ["task"])).invalid);
    expect(listing.invalid.map((task) => task.id)).toEqual(["broken-task"]);
  });

  test("shows each task's notes, answers, entries, used entries and snapshots, whatever its status", async () => {
    const tasks = await seedTasks(repo);
    writeEntry(repo, { id: "archived-from-done", sources: [tasks.done], status: "archived", text: "Old finding." });
    await recordContextIds(repo, tasks.active, ["archived-from-done"]);
    const snapshot = await ariJson<{ id: string }>(repo, ["memory", "--snapshot", "--task", tasks.active]);

    for (const id of Object.values(tasks)) {
      const notes = await ariJson<Notes>(repo, ["memory", "--notes", id]);
      expect(Object.keys(notes).sort()).toEqual(NOTES_KEYS);
      expect(Object.keys(notes.task).sort()).toEqual(TASK_KEYS);
      expect(notes.notes.map((note) => note.index)).toEqual(notes.notes.map((_, index) => index));
      const listed = await ariJson<{ entries: unknown[] }>(repo, ["memory", "--snapshots", "--task", id]);
      expect(notes.snapshots).toEqual(listed.entries as Notes["snapshots"]);
    }

    const done = await ariJson<Notes>(repo, ["memory", "--notes", tasks.done]);
    expect(done.task).toEqual({ id: tasks.done, pack: "basic", scope: ["src/**"], status: "done", title: TITLES.done });
    expect(done.notes.map(({ index, promoted, text }) => ({ index, promoted, text }))).toEqual([
      { index: 0, promoted: false, text: `First ${HIDDEN_LINE}` },
      { index: 1, promoted: false, text: "Second note\nwith a further line" },
    ]);
    expect(done.entries.map((entry) => [entry.id, entry.status])).toEqual([["archived-from-done", "archived"]]);

    const blocked = await ariJson<Notes>(repo, ["memory", "--notes", tasks.blocked]);
    expect(blocked.answers.map(({ answer, question }) => ({ answer, question }))).toEqual([
      { answer: `Yes, ${HIDDEN_LINE}`, question: `First question ${HIDDEN_LINE}?` },
      { answer: null, question: "Second question?" },
    ]);
    expect(blocked.answers[1]?.answeredAt).toBeNull();
    expect(blocked.answers[0]?.askedAt).toEqual(expect.any(String));
    expect(blocked.notes.at(-1)).toMatchObject({ promoted: true, text: `Yes, ${HIDDEN_LINE}` });
    expect(blocked.entries.map((entry) => entry.status)).toEqual(["active"]);

    const active = await ariJson<Notes>(repo, ["memory", "--notes", tasks.active]);
    expect(active.task.status).toBe("active");
    expect(active.snapshots.map((row) => row.id)).toEqual([snapshot.id]);
    expect((await ariJson<Notes>(repo, ["memory", "--notes", tasks.ready])).task.status).toBe("ready");
    expect((await ariJson<Notes>(repo, ["memory", "--notes", tasks.draft])).notes).toEqual([]);
  });

  test("records the entries a finished task used", async () => {
    const tasks = await seedTasks(repo);
    expect((await ariJson<Notes>(repo, ["memory", "--notes", tasks.done])).used).toEqual([]);
    writeEntry(repo, { id: "used-fact", text: "A fact the next task reads." });
    await recordContextIds(repo, tasks.active, ["used-fact"]);
    await finishActive(repo);

    expect((await ariJson<Notes>(repo, ["memory", "--notes", tasks.active])).used).toEqual(["used-fact"]);
    expect((await expectOk(repo, ["memory", "--notes", tasks.active])).stdout).toContain("Entries it used: used-fact");
  });

  test("an unknown task exits 1 and misuse exits 2 before anything is read", async () => {
    await seedTasks(repo);

    const unknown = await failure(["memory", "--notes", "no-such-task"], 1);
    expect(unknown.message).toBe('Task "no-such-task" does not exist');
    expect(unknown.hint).toContain("ari task");
    const two = await failure(["memory", "--notes", "one", "two"], 2);
    expect(two.message).toBe("ari memory --notes takes at most one task id");
    expect(two.hint).toBe("Run 'ari memory --notes' to list the tasks or 'ari memory --notes <task>' for one task.");
    for (const extra of [
      ["--all"],
      ["--kind", "fact"],
      ["--task", "done-work"],
      ["--path", "src/**"],
      ["--tier", "local"],
      ["--from", repo.parent],
      ["--search"],
      ["--snapshots"],
    ]) {
      expect((await failure(["memory", "--notes", ...extra], 2))._tag).toBe("UsageError");
    }
  });

  test("the text of the listing, of one task and of ari context escapes stored control characters", async () => {
    const tasks = await seedTasks(repo);
    writeEntry(repo, { id: "hidden-entry", sources: [tasks.done], text: HIDDEN_TEXT });

    const listing = (await expectOk(repo, ["memory", "--notes"])).stdout;
    const one = (await expectOk(repo, ["memory", "--notes", tasks.done])).stdout;
    const blocked = (await expectOk(repo, ["memory", "--notes", tasks.blocked])).stdout;

    for (const text of [listing, one, blocked]) {
      expect(withoutRaw(text), text).toBe(true);
      expect(text).toContain(ESCAPES.esc);
      expect(text).toContain(ESCAPES.rlo);
    }
    expect(listing).toContain(ESCAPES.cr);
    expect(one).toContain("  0 ");
    expect(one).toContain(`First ${ESCAPES.esc}[2Kwiped ${ESCAPES.cr}over ${ESCAPES.rlo}reversed`);
    expect(one).toContain(`fact hidden-entry: ${ESCAPES.esc}[31mred${ESCAPES.bel} and ${ESCAPES.rlo}reversed`);
    expect(one).toContain(`Snapshots in this worktree: 0; ari memory --snapshots --task ${tasks.done} lists them`);
    expect(blocked).toContain(`answered: Yes, ${ESCAPES.esc}[2Kwiped ${ESCAPES.cr}over`);
    expect(blocked).toContain("waiting for an answer");

    const context = (await expectOk(repo, ["context", tasks.done])).stdout;
    expect(withoutRaw(context)).toBe(true);
    expect(context).toContain(`: Done ${ESCAPES.esc}[2Kwiped \\rover ${ESCAPES.rlo}reversed\n`);
    expect(context).toContain(`:\n  \`\`\`\n  First ${ESCAPES.esc}[2Kwiped \n  over ${ESCAPES.rlo}reversed\n  \`\`\``);
    const pack = await ariJson<{ text: string }>(repo, ["context", tasks.done]);
    expect(pack.text).toContain(`: Done ${ESCAPES.esc}[2Kwiped \\rover ${RLO}reversed\n`);
    expect(pack.text).toContain(`:\n  \`\`\`\n  First ${ESC}[2Kwiped \n  over ${RLO}reversed\n  \`\`\``);
    expect(pack.text).not.toContain(CR);
  });
});
