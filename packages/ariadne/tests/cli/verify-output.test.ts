import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { startedTask } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { DONE_FILE, docsTask, entryOf, finishedTask, SEED, sourceTask } from "../helpers/verify";
import {
  CUT_LINE,
  ESC,
  GITHUB_TOKEN,
  gatesOf,
  HOME_PATH,
  HOSTILE,
  INERT_BRACKET,
  INVARIANT,
  NOISY,
  NOISY_RUN,
  NOISY_SCRIPT,
  NOISY_TEXT,
  PASSING,
  PRIVATE_RUN,
  PRIVATE_SCRIPT,
  PRIVATE_TEXT,
  positionOf,
  progressLines,
  SLOW,
  SLOW_SCRIPT,
  SLOW_TEXT,
  SPLIT_TOKEN_MARK,
  verifyOutput,
} from "../helpers/verify-output";
import {
  commandProbe,
  GATE_FILE,
  GATED_PACK,
  GATED_PACK_PATH,
  gatedProbed,
  probedDone,
  removeFiles,
} from "../helpers/verify-push";

const PACKAGE = join(import.meta.dir, "..", "..");
const SHIPPED_FILE = "src/shipped.txt";
const GATE_COMMAND = `probe gate && test -f ${GATE_FILE}`;
const WORKFLOW_COMMAND = /^\s*::/;
const SECONDS = /after \d+\.\d s$/;
const TIMED_OUT = /works should pass but timed out after \d+ ms$/;
const TAIL_BLOCK = [
  `    works (${NOISY}) output:`,
  "      | first line",
  "      | <redacted token>",
  "      | \\u001b[31mred",
  "      | ::error::boom",
  `      | ##${INERT_BRACKET}error]boom`,
];
const SHOWN_HOSTILE = `sh ${PRIVATE_SCRIPT} # ##${INERT_BRACKET}error]x\\u001b[31m`;
const PRIVATE_BLOCK = [
  `    works (${SHOWN_HOSTILE}) output:`,
  `      | ${CUT_LINE}`,
  "      | <redacted token>",
  "      | ~/projects/x",
];

const repo = perTestRepo(() =>
  seededRepo({ ...SEED, [NOISY_SCRIPT]: NOISY_TEXT, [PRIVATE_SCRIPT]: PRIVATE_TEXT, [SLOW_SCRIPT]: SLOW_TEXT }),
);

function tailAfterDetail(lines: readonly string[], detail: string, count: number): string[] {
  const at = lines.indexOf(`    ${detail}`);
  if (at < 0) throw new Error(`The report has no detail line "${detail}":\n${lines.join("\n")}`);
  return lines.slice(at + 1, at + 1 + count);
}

function noisyTask(): ReturnType<typeof sourceTask> {
  return sourceTask({
    checks: { fine: { run: PASSING }, works: { run: NOISY } },
    criteria: [{ checks: ["fine", "works"], id: "AC-1", text: "The change is done" }],
    invariants: [INVARIANT],
  });
}

async function removeDoneFile(): Promise<void> {
  removeFiles(repo, [DONE_FILE]);
  await repo.commitAll("remove the done file");
}

describe("ari verify --base shows the output of each command that missed its expectation", () => {
  test("prints the redacted tail behind a gutter, escaped and inert, and keeps it in the JSON", async () => {
    const fork = await repo.git("rev-parse", "HEAD");
    const { id } = await finishedTask(repo, noisyTask());
    await removeDoneFile();

    const { json, lines, report, text } = await verifyOutput(repo, ["--base", fork]);
    const entry = entryOf(report, id);

    expect(text.exitCode).toBe(1);
    expect(tailAfterDetail(lines, "works should pass but exited with 1", TAIL_BLOCK.length)).toEqual(TAIL_BLOCK);
    expect(text.stdout).not.toContain(ESC);
    expect(text.stdout).not.toContain(GITHUB_TOKEN);
    expect(text.stdout).not.toContain("##[");
    expect(lines.filter((line) => WORKFLOW_COMMAND.test(line))).toEqual([]);
    expect(json.exitCode).toBe(1);
    expect(json.stdout).not.toContain(GITHUB_TOKEN);
    expect(gatesOf(entry, "checks").map((gate) => gate.failing)).toEqual([[NOISY_RUN]]);
    expect(gatesOf(entry, "invariants")).toHaveLength(1);
    for (const gate of gatesOf(entry, "invariants")) expect(Object.keys(gate)).not.toContain("failing");
  });

  test("under --all redacts private data behind a colour code, drops a line that the 8 KiB limit cut and neutralises the command", async () => {
    const { id } = await finishedTask(repo, sourceTask({ checks: { works: { run: HOSTILE } } }));
    await removeDoneFile();

    const { json, lines, report, text } = await verifyOutput(repo, ["--all"]);

    expect(text.exitCode).toBe(1);
    expect(tailAfterDetail(lines, "works should pass but exited with 1", PRIVATE_BLOCK.length)).toEqual(PRIVATE_BLOCK);
    expect(gatesOf(entryOf(report, id), "checks").map((gate) => gate.failing)).toEqual([[PRIVATE_RUN]]);
    for (const output of [text.stdout, json.stdout]) {
      expect(output).not.toContain(GITHUB_TOKEN);
      expect(output).not.toContain(HOME_PATH);
      expect(output).not.toContain(SPLIT_TOKEN_MARK.repeat(2));
    }
    for (const run of [json, text]) {
      expect(progressLines(run.stderr)).toContain(`${id} checks: works started (timeout 300 s): ${SHOWN_HOSTILE}`);
      expect(run.stderr).not.toContain(ESC);
      expect(run.stderr).not.toContain("##[");
    }
    expect(text.stdout).not.toContain(ESC);
    expect(text.stdout).not.toContain("##[");
  });

  test("names each command on stderr as it starts and each one that missed its expectation, in order", async () => {
    const fork = await repo.git("rev-parse", "HEAD");
    const { id } = await finishedTask(repo, noisyTask());
    await removeDoneFile();

    const { json, text } = await verifyOutput(repo, ["--base", fork]);

    for (const run of [json, text]) {
      const lines = progressLines(run.stderr);
      const fine = positionOf(lines, (line) => line === `${id} checks: fine started (timeout 300 s): ${PASSING}`);
      const works = positionOf(lines, (line) => line === `${id} checks: works started (timeout 300 s): ${NOISY}`);
      const failed = positionOf(
        lines,
        (line) => line.startsWith(`${id} checks: works should pass but exited with 1 `) && SECONDS.test(line),
      );
      const invariant = positionOf(
        lines,
        (line) => line === `${id} invariants: invariants[0] started (timeout 300 s): ${INVARIANT}`,
      );
      expect([fine, works, failed, invariant]).toEqual([0, 1, 2, 3]);
      expect(lines).toHaveLength(4);
    }
    expect(() => JSON.parse(json.stdout)).not.toThrow();
  });

  test("prints a command that two tasks share once, and points the second task at the first", async () => {
    const fork = await repo.git("rev-parse", "HEAD");
    const shared = { checks: { works: { run: NOISY } } };
    const source = await finishedTask(repo, sourceTask(shared));
    const docs = await finishedTask(repo, docsTask(shared), { "docs/guide.md": "# Guide\n" });
    await removeDoneFile();

    const { json, lines, report } = await verifyOutput(repo, ["--base", fork]);
    const first = report.tasks.map((task) => task.task).find((task) => task === source.id || task === docs.id);

    expect(
      progressLines(json.stderr).filter((line) => line.endsWith(`started (timeout 300 s): ${NOISY}`)),
    ).toHaveLength(1);
    expect(lines.filter((line) => line === `    works (${NOISY}) output:`)).toHaveLength(1);
    expect(
      lines.filter((line) => line === `    works (${NOISY}) output: shown above under ${first} checks`),
    ).toHaveLength(1);
    for (const id of [source.id, docs.id]) {
      expect(gatesOf(entryOf(report, id), "checks").map((gate) => gate.failing)).toEqual([[NOISY_RUN]]);
    }
  });

  test("shows the tail of a check that timed out", async () => {
    const fork = await repo.git("rev-parse", "HEAD");
    const { id } = await finishedTask(repo, sourceTask({ checks: { works: { run: SLOW, timeout: 1 } } }));
    await removeDoneFile();

    const { json, lines, report } = await verifyOutput(repo, ["--base", fork]);
    const progress = progressLines(json.stderr);

    expect(progress).toContain(`${id} checks: works started (timeout 1 s): ${SLOW}`);
    expect(progress.filter((line) => line.startsWith(`${id} checks: works should pass but `))).toEqual([
      expect.stringMatching(TIMED_OUT),
    ]);
    expect(lines).toContain(`    works (${SLOW}) output:`);
    expect(lines).toContain("      | waiting");
    expect(gatesOf(entryOf(report, id), "checks").map((gate) => gate.failing)).toMatchObject([
      [{ command: SLOW, expect: "pass", name: "works", ok: false, outputTail: "waiting", timedOut: true }],
    ]);
  });

  test("shows a failing command gate of a project pack that printed nothing", async () => {
    const probe = commandProbe(repo);
    repo.write(GATED_PACK_PATH, GATED_PACK);
    const fork = await repo.commitAll("add the gated pack");
    const id = await startedTask(repo, gatedProbed("Ship the gated work", "shipped", SHIPPED_FILE));
    repo.write(GATE_FILE, "gate\n");
    repo.write(SHIPPED_FILE, "shipped\n");
    await probedDone(repo, probe);
    await probedDone(repo, probe);
    await repo.commitAll(`finish ${id}`);
    removeFiles(repo, [GATE_FILE]);
    await repo.commitAll("remove the gate file");

    const { json, lines, report } = await verifyOutput(repo, ["--base", fork], { ...probe.env, ARI_TRUST_CONFIG: "1" });
    const [failed, passed] = gatesOf(entryOf(report, id), "command");

    expect(failed).toMatchObject({ current: false, ok: false });
    expect(failed?.failing).toEqual([
      {
        command: GATE_COMMAND,
        exitCode: 1,
        expect: "pass",
        name: "command",
        ok: false,
        outputTail: "",
        timedOut: false,
      },
    ]);
    expect(passed).toMatchObject({ current: true, ok: true });
    expect(Object.keys(passed ?? {})).not.toContain("failing");
    expect(lines).toContain(`    command (${GATE_COMMAND}) printed no output`);
    expect(progressLines(json.stderr)).toContain(`${id} command: command started (timeout 300 s): ${GATE_COMMAND}`);
  });
});

describe("the documentation of what ari verify shows of a command", () => {
  test("the reference and the design describe the failing output and the progress lines", () => {
    const reference = readFileSync(join(PACKAGE, "docs", "reference.md"), "utf8");
    const design = readFileSync(join(PACKAGE, "docs", "design.md"), "utf8");

    expect(reference).toContain("plus `failing` when a re-run command missed its expectation");
    expect(reference).toContain("started (timeout");
    expect(reference).toContain("**What verify shows of a command.**");
    expect(design).toContain("**What a CI log shows.**");
  });
});
