import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SKIPPED_RUNS_BEFORE_BLOCK, skippedQuestion, skippedReason } from "../../src/services/run-queue/actions";
import { RECOVERED_KINDS } from "../../src/services/run-queue/report-schema";

const PACKAGE = join(import.meta.dir, "..", "..");
const REFERENCE = readFileSync(join(PACKAGE, "docs", "reference.md"), "utf8");
const DESIGN = readFileSync(join(PACKAGE, "docs", "design.md"), "utf8");
const README = readFileSync(join(PACKAGE, "README.md"), "utf8");
const AMEND = "git commit --amend --no-edit";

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

describe("the documentation of a stranded lease", () => {
  test("the reference gives the skipped reason, the bound and its question in the code's own words", () => {
    const queue = section(REFERENCE, "#### The queue");
    expect(queue).toContain(skippedReason("<cause>", "<worktree>"));
    expect(queue).toContain(skippedQuestion("<id>", Number.NaN, "<cause>", "<worktree>").replace("NaN", "<n>"));
    expect(queue).toContain(`in ${SKIPPED_RUNS_BEFORE_BLOCK} runs in a row (the lease's \`skippedRuns\`)`);
    expect(queue).toContain("It does not wait for a person in every case");
    expect(queue).toContain("at most once per run");
  });

  test("the reference describes how every lease moves on and what recovery does with creating and waiting leases", () => {
    const moves = section(REFERENCE, "#### How a lease moves on");
    for (const state of ["waiting", "blocked", "skipped", "unavailable", "integration"]) {
      expect(rowsOf(moves, `\`${state}\``)).toHaveLength(1);
    }
    expect(moves).toContain("(`recovered` kind `restarted`)");
    expect(moves).toContain("A `creating` lease whose record is already `active`, `blocked` or `done`");
    expect(moves).toContain("is integrated in the same run");
    expect(moves).toContain('(action `ari approve <id> --contract --reason "<text>"`)');
    expect(moves).toContain("(action `ari approve --config`)");
    expect(moves).toContain("after `git worktree unlock <worktree>` while it is locked");
  });

  test("the reference names the setup clean-up, the restarted kind and skippedRuns in the run state", () => {
    const setup = section(REFERENCE, "#### Worktrees, carried files and setup");
    expect(setup).toContain("it never deletes a directory entry such as a nested repository");
    expect(setup).toContain("It removes the worktree without `--force`");
    expect(section(REFERENCE, "#### Run state")).toContain("`skippedRuns`");
    const report = section(REFERENCE, "#### The report");
    for (const kind of RECOVERED_KINDS) expect(report).toContain(`\`${kind}\``);
  });

  test("the reference reports a crashed worker with its lease's outcome and a takeover without the sleep pass", () => {
    const workers = section(REFERENCE, "#### Parallel workers");
    expect(rowsOf(workers, "a child dies (SIGKILL, a crash)")[0]).toContain(
      "only a task whose lease is still `running` or `creating` is reported `skipped`",
    );
    expect(section(REFERENCE, "### Unattended runs")).toContain(
      "It takes the task over like a worker and drives it unattended: no sleep pass after `done`",
    );
    expect(section(REFERENCE, "#### Watching for new work")).toContain("ended other than `unavailable` or `skipped`");
  });

  test("the reference's table of what a person does covers the retry and every skipped case", () => {
    const person = section(REFERENCE, "#### What a person does");
    expect(rowsOf(person, "`integration`").find((row) => row.includes("re-verification"))).toContain(AMEND);
    const skipped = rowsOf(person, "`skipped`, kept");
    expect(skipped.some((row) => row.includes("git would not remove"))).toBe(true);
    expect(skipped.some((row) => row.includes("a worktree file that no longer reads"))).toBe(true);
    expect(skipped.some((row) => row.includes("record was reset to `ready`"))).toBe(true);
    expect(rowsOf(person, "`blocked`").some((row) => row.includes("`skippedRuns`"))).toBe(true);
  });

  test("every page says that a failed re-verification waits for a commit or a move of the branch", () => {
    expect(section(REFERENCE, "#### How a lease moves on")).toContain(
      "after a failed re-verification (step `verify`), which waits until the integration branch or the task branch moves; a git failure at any step is retried in the next run",
    );
    expect(DESIGN).toContain(
      "A re-verification that failed waits at step `verify` until the integration branch or the task branch moves",
    );
    expect(README).toContain("the next run verifies it again whatever its tree");
    expect(DESIGN).not.toContain("repeated by every later run");
    expect(README).not.toContain("which every run verifies again");
  });

  test("the design and the README tell the same rules", () => {
    expect(DESIGN).toContain("does not wait for a person in every case");
    expect(DESIGN).toContain("(`recovered` kind `restarted`)");
    expect(DESIGN).toContain("no sleep pass after `done` and no pruning of run files");
    expect(DESIGN).toContain(AMEND);
    expect(README).toContain("after its agent loop is skipped in 2 runs in a row it is `blocked`");
    expect(README).toContain("the task stays `skipped` in every run without blocking");
    expect(DESIGN).toContain("A recovery error also leaves the lease `skipped`");
    expect(DESIGN).not.toContain("a worker's error, a recovery error)");
    expect(section(REFERENCE, "#### The queue")).toContain("but it never counts toward `skippedRuns`");
    expect(section(REFERENCE, "#### The queue")).not.toContain("or a recovery error) keeps its worktree");
    expect(README).toContain("removes the worktree without `--force`, so the task starts afresh");
    expect(README).toContain(AMEND);
    expect(README).toContain("only a task whose lease is still running is `skipped`");
  });
});
