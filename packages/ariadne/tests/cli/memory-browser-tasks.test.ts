import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { ari, ariJson, expectOk } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import {
  CR,
  ESC,
  ESCAPES,
  HIDDEN_LINE,
  listedIds,
  RLO,
  type Snapshots,
  seedTasks,
  stdoutOf,
  type TaskFixture,
  withoutRaw,
  writeEntry,
} from "../helpers/memory-browser";
import { CANCEL, inTerminalSteps, notes, prompts, type Step, values } from "../helpers/terminal";

const MEMORY = "Memory";
const TASKS = "Tasks";
const ALL_SNAPSHOTS = "Snapshots in this worktree";
const HIDDEN = [ESC, CR, RLO];

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n", "src/app.txt": "v1\n" }));

function step(kind: Step["kind"], message: string, answer: Step["answer"]): Step {
  return { answer, kind, message };
}

async function seeded(): Promise<TaskFixture & { snapshots: string[] }> {
  const tasks = await seedTasks(repo);
  writeEntry(repo, { id: "learned-in-done", sources: [tasks.done], text: "Done tasks teach." });
  writeEntry(repo, { id: "archived-in-done", sources: [tasks.done], status: "archived", text: "Old lesson." });
  const first = await ariJson<{ id: string }>(repo, ["memory", "--snapshot", "--reason", "first"]);
  await expectOk(repo, ["note", "Between the snapshots"]);
  const second = await ariJson<{ id: string }>(repo, ["memory", "--snapshot", "--reason", `Why ${HIDDEN_LINE}`]);
  return { ...tasks, snapshots: [first.id, second.id] };
}

describe("the task and snapshot views of ari memory --browse", () => {
  test("Tasks lists every task newest first, and a task's note is the text of ari memory --notes <id>", async () => {
    const tasks = await seeded();

    const session = await inTerminalSteps(
      repo,
      ["memory", "--browse"],
      [
        step("select", MEMORY, "tasks"),
        step("select", TASKS, `task:${tasks.done}`),
        step("select", `Task ${tasks.done}`, "entries"),
        step("select", "Knowledge entries", "back"),
        step("select", `Task ${tasks.done}`, "back"),
        step("select", TASKS, `task:${tasks.ready}`),
        step("select", `Task ${tasks.ready}`, CANCEL),
        step("select", TASKS, `task:${tasks.blocked}`),
        step("select", `Task ${tasks.blocked}`, "back"),
        step("select", TASKS, "back"),
        step("select", MEMORY, "exit"),
      ],
    );

    const listing = await ariJson<{ tasks: { id: string }[] }>(repo, ["memory", "--notes"]);
    const [list] = prompts(session, TASKS);
    expect(values(list)).toEqual([...listing.tasks.map((row) => `task:${row.id}`), "back"]);
    expect(values(list)).toHaveLength(6);
    const hintOf = (id: string) => list?.options.find((option) => option.value === `task:${id}`)?.hint;
    expect(hintOf(tasks.done)).toBe("2 notes, 2 unpromoted, 0 answers, 2 entries");
    expect(hintOf(tasks.blocked)).toBe("2 notes, 1 unpromoted, 2 answers, 1 entry");
    const noteOf = (id: string) => notes(session).find((note) => note.title === id);
    const [done, ready, blocked] = [noteOf(tasks.done), noteOf(tasks.ready), noteOf(tasks.blocked)];
    expect(done).toEqual({
      text: await stdoutOf(repo, ["memory", "--notes", tasks.done]),
      title: tasks.done,
      type: "note",
    });
    expect(done?.text).toContain("learned-in-done");
    expect(done?.text).toContain("archived-in-done (archived)");
    expect(ready?.text).toBe(await stdoutOf(repo, ["memory", "--notes", tasks.ready]));
    expect(blocked?.text).toContain("waiting for an answer");
    expect(blocked?.text).toContain("Notes:\n  0 ");

    const [doneView] = prompts(session, `Task ${tasks.done}`);
    expect(values(doneView)).toEqual(["back", "entries", "snapshots"]);
    expect(doneView?.options.find((option) => option.value === "entries")?.disabled).toBe(false);
    expect(doneView?.options.find((option) => option.value === "snapshots")?.disabled).toBe(true);
    const [readyView] = prompts(session, `Task ${tasks.ready}`);
    expect(readyView?.options.filter((option) => option.disabled).map((option) => option.value)).toEqual([
      "entries",
      "snapshots",
    ]);
    const [entries] = prompts(session, "Knowledge entries");
    const offered = values(entries).filter((value) => value.startsWith("entry:"));
    expect(offered).toEqual((await listedIds(repo, ["--task", tasks.done])).map((id) => `entry:${id}`));
  });

  test("a task's snapshots and the worktree's snapshots list newest first and show as ari memory --snapshots <id>", async () => {
    const tasks = await seeded();

    const session = await inTerminalSteps(
      repo,
      ["memory", "--browse"],
      [
        step("select", MEMORY, "tasks"),
        step("select", TASKS, `task:${tasks.active}`),
        step("select", `Task ${tasks.active}`, "snapshots"),
        step("select", `Snapshots of ${tasks.active} in this worktree`, "back"),
        step("select", `Task ${tasks.active}`, "back"),
        step("select", TASKS, CANCEL),
        step("select", MEMORY, "snapshots"),
        step("select", ALL_SNAPSHOTS, `snapshot:${tasks.snapshots[1]}`),
        step("select", ALL_SNAPSHOTS, "back"),
        step("select", MEMORY, "exit"),
      ],
    );

    const forTask = await ariJson<Snapshots>(repo, ["memory", "--snapshots", "--task", tasks.active]);
    const [ofTask] = prompts(session, `Snapshots of ${tasks.active} in this worktree`);
    expect(values(ofTask)).toEqual([...forTask.entries.map((row) => `snapshot:${row.id}`).reverse(), "back"]);
    const every = await ariJson<Snapshots>(repo, ["memory", "--snapshots"]);
    const [all] = prompts(session, ALL_SNAPSHOTS);
    expect(values(all)).toEqual([...every.entries.map((row) => `snapshot:${row.id}`).reverse(), "back"]);
    expect(values(all).slice(0, 2)).toEqual([`snapshot:${tasks.snapshots[1]}`, `snapshot:${tasks.snapshots[0]}`]);
    const shown = notes(session).find((note) => note.title === tasks.snapshots[1]);
    expect(shown?.text).toBe(await stdoutOf(repo, ["memory", "--snapshots", tasks.snapshots[1] ?? ""]));
  });

  test("the snapshot list and a snapshot's view escape a stored reason", async () => {
    const tasks = await seeded();

    for (const args of [
      ["memory", "--snapshots"],
      ["memory", "--snapshots", tasks.snapshots[1] ?? ""],
    ]) {
      const text = await stdoutOf(repo, args);
      expect(text, args.join(" ")).toContain(`Why ${ESCAPES.esc}[2Kwiped ${ESCAPES.cr}over ${ESCAPES.rlo}reversed`);
      expect(withoutRaw(text, HIDDEN), text).toBe(true);
    }
  });

  test("titles and reasons reach labels and hints only escaped", async () => {
    const tasks = await seeded();

    const session = await inTerminalSteps(
      repo,
      ["memory", "--browse"],
      [
        step("select", MEMORY, "tasks"),
        step("select", TASKS, "back"),
        step("select", MEMORY, "knowledge"),
        step("select", "Knowledge entries", "filter"),
        step("select", "Filter knowledge", "task"),
        step("select", "Entries from task", CANCEL),
        step("select", "Filter knowledge", "back"),
        step("select", "Knowledge entries", "back"),
        step("select", MEMORY, "snapshots"),
        step("select", ALL_SNAPSHOTS, "back"),
        step("select", MEMORY, "exit"),
      ],
    );

    const texts = (message: string, value: string): string => {
      const option = prompts(session, message)[0]?.options.find((item) => item.value === value);
      return `${option?.label} ${option?.hint}`;
    };
    for (const text of [
      texts(TASKS, `task:${tasks.done}`),
      texts("Entries from task", `task:${tasks.done}`),
      texts(ALL_SNAPSHOTS, `snapshot:${tasks.snapshots[1]}`),
    ]) {
      expect(withoutRaw(text, HIDDEN), text).toBe(true);
      for (const escaped of [ESCAPES.esc, ESCAPES.cr, ESCAPES.rlo]) expect(text).toContain(escaped);
    }
  });

  test("in a linked worktree the browser lists only that worktree's snapshots", async () => {
    const tasks = await seeded();
    const linked = join(repo.parent, "blocked-worktree");
    const saved = await ari(repo, ["memory", "--snapshot", "--task", tasks.blocked, "--json"], { cwd: linked });
    expect(saved.exitCode, saved.stderr).toBe(0);
    const { id } = JSON.parse(saved.stdout) as { id: string };

    const session = await inTerminalSteps(
      repo,
      ["memory", "--browse"],
      [step("select", MEMORY, "snapshots"), step("select", ALL_SNAPSHOTS, CANCEL), step("select", MEMORY, CANCEL)],
      { cwd: linked },
    );

    expect(values(prompts(session, ALL_SNAPSHOTS)[0])).toEqual([`snapshot:${id}`, "back"]);
    expect(prompts(session, MEMORY)[0]?.options.find((option) => option.value === "snapshots")?.hint).toBe(
      "1 in this worktree",
    );
  });
});
