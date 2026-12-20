import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { INTERRUPTED_LINE } from "../../src/services/run-prompt";
import {
  DRIVER_ENDED_CAUSE,
  DRIVER_STOPPED_CAUSE,
  INTERRUPTED_RUNS_BEFORE_BLOCK,
  SKIPPED_RUNS_BEFORE_BLOCK,
  skippedQuestion,
} from "../../src/services/run-queue/actions";
import { agentGoneDetail } from "../../src/services/run-queue/recovery";

const PACKAGE = join(import.meta.dir, "..", "..");
const REFERENCE = readFileSync(join(PACKAGE, "docs", "reference.md"), "utf8");
const DESIGN = readFileSync(join(PACKAGE, "docs", "design.md"), "utf8");
const README = readFileSync(join(PACKAGE, "README.md"), "utf8");
const AGENTS = readFileSync(join(PACKAGE, "AGENTS.md"), "utf8");
const PAGES = [
  ["reference", REFERENCE],
  ["design", DESIGN],
  ["README", README],
] as const;
const NEVER_SETTLED = "never settled from the tree it left";
const DONE_BY_PERSON = "`ari done` in the worktree, and the next run commits it without a turn";
const NO_ATTEMPT =
  "turn that timed out or exited non-zero without changing the tree spends no attempt when its run dies before it settles";
const COUNTED =
  "a worker or a takeover that ends while it drives a task, other than through a Ctrl-C, SIGTERM or SIGHUP that ari handles, counts towards the 2 runs in a row";
const UNDEFINED_TERM = "the interrupted line";
const AMERICAN_TOWARD = /\btoward `(?:skippedRuns|interruptedRuns)`|\btoward the \d (?:stopped )?runs in a row/g;
const LOCKED_WORDING = ["does not count toward `skippedRuns`", "but it never counts toward `skippedRuns`"];
const PGID_PLACEHOLDER = "<pgid>";

function section(text: string, heading: string): string {
  const start = text.indexOf(`\n${heading}\n`);
  if (start === -1) throw new Error(`no section ${heading}`);
  const rest = text.slice(start + heading.length + 2);
  const end = rest.search(/\n#{2,4} /);
  return end === -1 ? rest : rest.slice(0, end);
}

function rowsOf(text: string, first: string): string[] {
  return text.split("\n").filter((line) => line.startsWith(`| ${first} `));
}

describe("the documentation of vanished turns and of runs that die while they drive a task", () => {
  test.each(PAGES)("the %s says that a vanished turn gets one interrupted turn and no attempt", (_, text) => {
    expect(text).toContain(NEVER_SETTLED);
    expect(text).toContain(DONE_BY_PERSON);
    expect(text).toContain(NO_ATTEMPT);
    expect(text).toContain(COUNTED);
    expect(text).not.toContain("ended on its own");
    expect(text).not.toContain("other than through a Ctrl-C or SIGTERM that ari handles");
  });

  test("the reference describes recovery, the takeover and the bound in the code's own words", () => {
    const moves = section(REFERENCE, "#### How a lease moves on");
    expect(moves).toContain(
      "A turn whose agent group ended while no run watched it is never settled from the tree it left",
    );
    expect(moves).toContain(`\`${agentGoneDetail(Number.NaN).replace("NaN", PGID_PLACEHOLDER)}\``);
    expect(moves).toContain("gets one turn whose prompt holds the interrupted line and spends no attempt");
    expect(moves).toContain("also when its checks already pass on that tree");
    expect(rowsOf(moves, "`running`, whose process ended")).toHaveLength(1);
    expect(rowsOf(moves, "`running`, whose process ended")[0]).toContain(
      "when a Ctrl-C, SIGTERM or SIGHUP that ari handled stopped that process, towards `interruptedRuns`, and the third in a row blocks it",
    );
    expect(rowsOf(moves, "`leftover`")[0]).toContain("the resume counts like that of a `running` lease");
    const unattended = section(REFERENCE, "### Unattended runs");
    expect(unattended).toContain(
      "The one thing an interrupt writes is the lease's `interrupted` mark, which also starts `skippedRuns` again",
    );
    expect(unattended).toContain("for a task whose child it was still starting");
    expect(unattended).toContain(
      "a turn that had not ended is resumed with one turn whose prompt holds the interrupted line and spends no attempt, while a turn that had ended before the interrupt is still settled without a turn",
    );
    expect(unattended).toContain(
      "after a stopped or vanished turn its first prompt holds the interrupted line and no attempt is spent, also when the checks already pass on the tree that turn left",
    );
    expect(unattended).toContain("The takeover itself never counts towards `skippedRuns`");
    expect(unattended).toContain(
      `The interrupted line follows the stage's instruction in the agent's prompt and reads \`${INTERRUPTED_LINE}\``,
    );
    expect(unattended.indexOf(INTERRUPTED_LINE)).toBeLessThan(
      unattended.indexOf("after a stopped or vanished turn its first prompt holds the interrupted line"),
    );
    const queue = section(REFERENCE, "#### The queue");
    expect(queue).toContain(skippedQuestion("<id>", SKIPPED_RUNS_BEFORE_BLOCK, DRIVER_ENDED_CAUSE, "<worktree>"));
    expect(queue).toContain(skippedQuestion("<id>", INTERRUPTED_RUNS_BEFORE_BLOCK, DRIVER_STOPPED_CAUSE, "<worktree>"));
    expect(queue).toContain("which recovery leaves `leftover` until the group is empty");
    expect(queue).toContain("A settled turn resets the count");
    expect(queue).toContain("A handled Ctrl-C, SIGTERM or SIGHUP resets the count too");
    expect(queue).toContain(
      "a Ctrl-C followed by one run that dies during the task's turn leaves the task resumable, and the run after that integrates it",
    );
    expect(queue).toContain(
      "a run that died never resets it, so stops and deaths that alternate still reach one of the two bounds",
    );
    expect(queue).toContain(
      "An agent that kills its run on every turn therefore costs at most 2 turns before a person hears of it, and one that stops its run with a signal that ari handles at most 3",
    );
    expect(queue).toContain("these three and the block after 2 `unavailable` runs");
  });

  test("the reference names the interrupt marks, the crash count and the person's action", () => {
    const state = section(REFERENCE, "#### Run state");
    expect(state).toContain(
      "`interrupted`, `true` once a Ctrl-C, SIGTERM or SIGHUP that ari handled stopped the process that drove the task",
    );
    expect(state).toContain(
      "`interruptedRuns`, its count of runs in a row that such an interrupt stopped while they drove the task, written only while it is above 0",
    );
    const workers = section(REFERENCE, "#### Parallel workers");
    expect(workers).toContain("Each child marks its task's lease `interrupted` from its own clean-up");
    expect(workers).toContain(
      "the supervisor marks the lease of every task whose child was still running when the signal arrived, or whose child it was still starting",
    );
    expect(workers).toContain(
      "A task whose child had already exited earlier in the run, such as one whose worker crashed, is not marked, so the next run still counts that crash towards `skippedRuns`",
    );
    expect(rowsOf(workers, "a child dies (SIGKILL, a crash)")[0]).toContain("counts the crash towards `skippedRuns`");
    const person = section(REFERENCE, "#### What a person does");
    const blocked = rowsOf(person, "`blocked`");
    expect(
      blocked.some((row) =>
        row.includes("or the process that drove it ended before it recorded an outcome, in 2 runs in a row"),
      ),
    ).toBe(true);
    expect(
      blocked.some((row) =>
        row.includes("or a signal that ari handles stopped that process in 3 runs in a row (`interruptedRuns`)"),
      ),
    ).toBe(true);
  });

  test("the design, the README and the package guide tell the same rules", () => {
    expect(DESIGN).toContain(`(\`${DRIVER_ENDED_CAUSE}\`)`);
    expect(DESIGN).toContain(`with the cause \`${DRIVER_STOPPED_CAUSE}\``);
    expect(DESIGN).toContain("A settled turn resets the count");
    expect(DESIGN).toContain("but a death never does, so stops and deaths that alternate still reach a person");
    expect(DESIGN).toContain("`interrupted` out while it is false and `interruptedRuns` out while it is 0");
    expect(DESIGN).toContain(
      "The one mark an interrupt leaves is the lease's `interrupted`, which also starts `skippedRuns` again",
    );
    expect(DESIGN).toContain("a turn that had ended before the signal is still settled without a turn");
    expect(README).toContain("a settled turn starts the count again, and so does a Ctrl-C");
    expect(README).toContain("3 in a row without a settled turn block the task the same way");
    expect(README).toContain(
      "records `interrupted` until the next run takes the task up again, and `interruptedRuns` while such runs follow each other without a settled turn; ari 0.11 and earlier cannot read such a lease either",
    );
    expect(DESIGN).toContain(
      "so ari 0.10 reads a lease only while it holds none of the three, and ari 0.11 only while it holds neither `interrupted` nor `interruptedRuns`",
    );
    expect(DESIGN).toContain("A lease can hold `skippedRuns` although its loop never ended `skipped`");
    expect(REFERENCE).toContain(
      "so ari 0.10 rejects a lease only while it holds one of these, and ari 0.11 only while it holds `interrupted` or `interruptedRuns`",
    );
    expect(AGENTS).toContain(
      "so ari 0.10 reads a lease only while it holds none of the three and ari 0.11 only while it holds neither `interrupted` nor `interruptedRuns`",
    );
    expect(README).toContain("A lease also records `skippedRuns` when a run that drove its task died");
    for (const text of [DESIGN, REFERENCE, AGENTS]) {
      expect(text).not.toContain("never skipped or interrupted");
      expect(text).not.toContain("still reads a lease that was never skipped");
    }
    expect(README).toContain("without counting the stopped run towards the 2 runs in a row");
    expect(README).toContain(
      "gets one more turn, whose prompt says that the previous turn was interrupted and that its changes are still in the worktree",
    );
    expect(README).not.toContain(UNDEFINED_TERM);
    expect(DESIGN).toContain(
      "gets one turn with the interrupted line, which tells the agent that the previous turn was interrupted before ari checked it",
    );
    expect(AGENTS).toContain(
      "leaves `skippedRuns` out while it is 0, `interrupted` out while it is false and `interruptedRuns` out while it is 0",
    );
    expect(AGENTS).toContain("or one whose driving process ended in 2 runs in a row");
    expect(AGENTS).toContain("or one that a handled interrupt stopped in 3 runs in a row");
    expect(AGENTS).toContain("`queue.current`, the pool's running children and `queue.driving`");
    expect(AGENTS).toContain("or one whose worker had already exited");
    expect(DESIGN).toContain("never for one whose child had already crashed");
    expect(AGENTS).toContain("only for a turn that gets a full settle");
  });

  test.each([...PAGES, ["package guide", AGENTS] as const])(
    "the %s counts runs towards a bound in British English",
    (_, text) => {
      const unlocked = LOCKED_WORDING.reduce((rest, phrase) => rest.replaceAll(phrase, ""), text);
      expect(unlocked.match(AMERICAN_TOWARD) ?? []).toEqual([]);
    },
  );
});
