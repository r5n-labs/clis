import { beforeEach, describe, expect, test } from "bun:test";
import type { ReplayReport } from "../../src/services/replay";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { activeTask, addEntries, ari, ariJson, basicTask, entry, finishActive } from "./helpers";

const ESCAPE_CODE_POINT = 0x1b;
const ESC = String.fromCodePoint(ESCAPE_CODE_POINT);
const COLOUR_FILE = "src/colour.txt";
const COLOUR_CHECK = `printf '\\033[31mred\\n'; test -f ${COLOUR_FILE}`;
const QUIET_CHECK = `test -f ${COLOUR_FILE}`;
const TAIL_INDENT = /^ {4}/;

const repo = perTestRepo(() => seededRepo({ "src/app.txt": "v1\n", "docs/readme.md": "# Docs\n" }));
let source: string;
let docs: string;

beforeEach(async () => {
  source = await activeTask(
    repo,
    basicTask("Fix the source", {
      checks: {
        absent: { expect: "fail", run: "test -f src/never.txt" },
        proof: { expect: "regression", run: "test -f src/done.txt" },
      },
      criteria: [{ checks: ["proof"], id: "AC-1", text: "The proof passes" }],
    }),
  );
  repo.write("src/done.txt", "done\n");
  await finishActive(repo);
  docs = await activeTask(
    repo,
    basicTask("Write docs", { checks: { works: { run: "test -f docs/readme.md" } }, scope: ["docs/**"] }),
  );
  await finishActive(repo);
  addEntries(
    repo,
    entry({ id: "source-gotcha", kind: "gotcha", sources: [source], text: "The proof needs done.txt." }),
  );
  await repo.commitAll("finish tasks");
});

describe("ari verify --replay", () => {
  test("re-runs only the done tasks whose scope changed and reports the regressions with their knowledge", async () => {
    await repo.git("rm", "--quiet", "src/done.txt");
    await repo.commitAll("break the source");

    const { data, exitCode } = ariJson<ReplayReport>(repo, "verify", "--replay");

    expect(exitCode).toBe(1);
    expect(data.since).toBe("HEAD~1");
    expect(data.regressed).toEqual([source]);
    expect(data.tasks.map((task) => [task.task, task.ok, task.knowledge])).toEqual([
      [source, false, ["source-gotcha"]],
    ]);
    expect(data.tasks[0]?.checks.map((check) => [check.name, check.expect, check.ok])).toEqual([
      ["absent", "fail", true],
      ["proof", "pass", false],
    ]);
    expect(data.tasks).not.toContainEqual(expect.objectContaining({ task: docs }));
  });

  test("expects what the final gates required of a check, whatever the contract says about it", async () => {
    const id = await activeTask(
      repo,
      basicTask("Declare a failing check", {
        checks: { works: { expect: "fail", run: "test -f docs/readme.md" } },
        scope: ["docs/**"],
      }),
    );
    await finishActive(repo);
    const finished = await repo.commitAll("finish the task");
    repo.write("docs/guide.md", "# Guide\n");

    const { data, exitCode } = ariJson<ReplayReport>(repo, "verify", "--replay", "--since", finished);

    expect(exitCode).toBe(0);
    const task = data.tasks.find((candidate) => candidate.task === id);
    expect(task?.checks.map((check) => [check.name, check.expect, check.ok])).toEqual([["works", "pass", true]]);
  });

  test("shows a regressed check's tail escaped behind a gutter, names it on stderr and keeps the raw tail in the JSON", async () => {
    const id = await activeTask(
      repo,
      basicTask("Colour the output", {
        checks: { colour: { run: COLOUR_CHECK }, quiet: { run: QUIET_CHECK } },
        criteria: [{ checks: ["colour", "quiet"], id: "AC-1", text: "The colour file exists" }],
      }),
    );
    repo.write(COLOUR_FILE, "colour\n");
    await finishActive(repo);
    await repo.commitAll("finish the colour task");
    await repo.git("rm", "--quiet", COLOUR_FILE);
    await repo.commitAll("remove the colour file");

    const text = ari(repo, "verify", "--replay");
    const { data, stderr } = ariJson<ReplayReport>(repo, "verify", "--replay");
    const lines = text.stdout.split("\n");
    const quiet = lines.indexOf(`  quiet should pass: ${QUIET_CHECK}`);

    expect(text.exitCode).toBe(1);
    expect(lines).toContain(`REGRESSED ${id}`);
    expect(lines).toContain("    | \\u001b[31mred");
    expect(quiet).toBeGreaterThan(0);
    expect(lines[quiet + 1] ?? "").not.toMatch(TAIL_INDENT);
    expect(text.stdout).not.toContain(ESC);
    for (const output of [text.stderr, stderr]) {
      expect(output).toContain(`ari verify: ${id} checks: colour started (timeout 300 s): ${COLOUR_CHECK}`);
      expect(output).toMatch(
        new RegExp(`^ari verify: ${id} checks: colour should pass but exited with 1 after \\d+\\.\\d s$`, "m"),
      );
    }
    const colour = data.tasks.find((task) => task.task === id)?.checks.find((check) => check.name === "colour");
    expect(colour).toMatchObject({ ok: false, outputTail: `${ESC}[31mred` });
  });

  test("passes when the affected tasks still pass, and fails on a reference that names no commit", async () => {
    repo.write("docs/guide.md", "# Guide\n");
    await repo.commitAll("more docs");

    const run = ari(repo, "verify", "--replay");
    expect(run.exitCode).toBe(0);
    expect(run.stdout).toBe(`Replayed 1 done tasks against HEAD~1 (1 changed files)\nok ${docs}\n`);

    const missing = ari(repo, "verify", "--replay", "--since", "no-such-ref");
    expect(missing.exitCode).toBe(1);
    expect(missing.stderr).toContain('"no-such-ref" does not name a commit');
  });
});
