import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { HOOK_FILES } from "../fixtures/ari-0.7/hooks";
import { ari, ariJson, expectOk, startedTask } from "../helpers/cli";
import { createRepo, perTestRepo, seededRepo } from "../helpers/git-repo";
import { activeTask, basicTask, configure, doneTask, ledgerIds, recordContextIds } from "../memory/helpers";
import { DESIGN, designText, readEntry, snapshotIds, startSdlc, TASK } from "../snapshots/helpers";

type Event = { type: string; detail: Record<string, unknown> };

const AUTO_MEMORY_LINE = ',\n  "autoMemoryEnabled": false\n}\n';
const FILE_END = "\n}\n";

const repo = perTestRepo(() => seededRepo({ "src/app.txt": "v1\n" }));

function hook(event: string, payload: object = {}): ReturnType<typeof ari> {
  return ari(repo, ["hook", "claude", event], { stdin: JSON.stringify({ cwd: repo.root, ...payload }) });
}

function journal(task: string): Event[] {
  const path = join(repo.root, ".git", "ari", "journal", `${task}.jsonl`);
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8")
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as Event);
}

async function finishedWithJournal(): Promise<string> {
  const finished = await doneTask(repo, "Ship it", "src/done.txt");
  await recordContextIds(repo, finished, ["late-entry"]);
  return finished;
}

describe("the hook events that feed ari's memory", () => {
  test("after-tool appends an edit event to the active task's journal", async () => {
    const id = await activeTask(repo, basicTask("Keep going"));

    const result = await hook("after-tool", {
      tool_input: { file_path: join(repo.root, "src/app.txt") },
      tool_name: "Write",
    });

    expect(result).toMatchObject({ exitCode: 0, stdout: "" });
    expect(journal(id).at(-1)).toMatchObject({ detail: { paths: ["src/app.txt"] }, type: "edit" });
  });

  test("pre-compact saves a snapshot, appends a compact event and runs the sleep pass", async () => {
    const finished = await finishedWithJournal();
    await startSdlc(repo);
    repo.write(DESIGN, designText("v1"));

    const result = await hook("pre-compact");

    expect(result).toMatchObject({ exitCode: 0, stderr: "", stdout: "" });
    const [id = ""] = snapshotIds(repo);
    expect(readEntry(repo, id)).toMatchObject({ task: TASK, trigger: "pre-compact" });
    expect(journal(TASK).some((event) => event.type === "compact")).toBe(true);
    expect(journal(finished)).toEqual([]);
    expect(ledgerIds(repo)).toHaveLength(1);
  });

  test("a failing pre-compact sleep pass warns, allows and keeps the snapshot", async () => {
    await finishedWithJournal();
    await startSdlc(repo);
    repo.write(DESIGN, designText("v1"));
    rmSync(join(repo.root, ".git/ari/sleep"), { force: true, recursive: true });
    writeFileSync(join(repo.root, ".git/ari/sleep"), "not a directory\n");

    const result = await hook("pre-compact");

    expect(result).toMatchObject({ exitCode: 0, stdout: "" });
    expect(result.stderr).toContain("the sleep pass before compaction failed");
    expect(result.stderr).toContain("ari memory --sleep");
    const [id = ""] = snapshotIds(repo);
    expect(readEntry(repo, id)).toMatchObject({ trigger: "pre-compact" });
    expect(journal(TASK).some((event) => event.type === "compact")).toBe(true);
  });

  test("stop blocks once for changes no gate has passed, and runs the sleep pass when knowledge.sleepOnStop is on", async () => {
    const finished = await finishedWithJournal();
    configure(repo, { sleepOnStop: true });
    await activeTask(repo, basicTask("Keep going", { checks: { works: { run: "test -f src/next.txt" } } }));

    const blocked = await hook("stop");
    expect(JSON.parse(blocked.stdout)).toMatchObject({ decision: "block" });
    expect(ledgerIds(repo)).toEqual([]);

    const allowed = await hook("stop");
    expect(allowed).toMatchObject({ exitCode: 0, stdout: "" });
    expect(journal(finished)).toEqual([]);
    expect(ledgerIds(repo)).toHaveLength(1);
  });
});

describe("hook registrations", () => {
  test.each(Object.keys(HOOK_FILES))(
    "ari install --agent %s --hooks writes ari 0.7's registrations byte for byte",
    async (agent) => {
      const captured = HOOK_FILES[agent];
      if (captured === undefined) throw new Error(`no captured hooks for ${agent}`);
      const fresh = await createRepo();
      try {
        await expectOk(fresh, ["install", "--agent", agent, "--hooks"]);

        const written = fresh.read(captured.file);
        const expected =
          agent === "claude" ? `${captured.text.slice(0, -FILE_END.length)}${AUTO_MEMORY_LINE}` : captured.text;
        expect(written).toBe(expected);
      } finally {
        fresh.dispose();
      }
    },
  );
});

describe("the memory fields of the lifecycle commands", () => {
  test("ari approve and ari done name their snapshots when ari done advances a stage", async () => {
    await startSdlc(repo);
    repo.write(DESIGN, designText("v1"));

    const approved = await ariJson<{ snapshot?: string }>(repo, ["approve", TASK]);
    expect(approved.snapshot).toBeDefined();

    const advanced = await ariJson<{ outcome: string; snapshot?: string }>(repo, ["done"]);
    expect(advanced.outcome).toBe("advanced");
    expect(advanced.snapshot).toBeDefined();
  });

  test("ari done finishes a task without a sleep pass, so its result has no sleep key", async () => {
    const id = await activeTask(repo, basicTask("Small fix", { checks: { works: { run: "test -f src/fix.txt" } } }));
    repo.write("src/fix.txt", "fixed\n");

    const finished = await ariJson<{ outcome: string; sleep?: unknown; task: string }>(repo, ["done"]);

    expect(finished).toMatchObject({ outcome: "done", task: id });
    expect(Object.keys(finished)).not.toContain("sleep");
  });

  test("ari approve --answer names the decision entry it records", async () => {
    const id = await startedTask(repo, {
      checks: { works: { run: "test -f src/done.txt" } },
      criteria: [{ checks: ["works"], id: "AC-1", text: "The change is done" }],
      scope: ["src/**"],
      title: "Ask first",
    });
    await expectOk(repo, ["task", id, "--block", "Which retry helper?"]);

    const resolved = await ariJson<{ knowledgeId?: string }>(repo, [
      "approve",
      id,
      "--answer",
      "Use the retry helper from src",
    ]);

    expect(resolved.knowledgeId).toBeDefined();
  });
});
