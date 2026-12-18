import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { WATCH_BACKOFF_CAP_SECONDS } from "../../src/services/run-watch/loop";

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
const THREE_STRIKES = ["passes in a row failed", "three failed passes", "three such passes in a row"];

function section(text: string, heading: string): string {
  const start = text.indexOf(`\n${heading}\n`);
  if (start === -1) throw new Error(`no section ${heading}`);
  const rest = text.slice(start + heading.length + 2);
  const end = rest.search(/\n#{2,4} /);
  return end === -1 ? rest : rest.slice(0, end);
}

describe("the documentation of a run that goes on when one task breaks", () => {
  test.each(PAGES)("the %s says that an expected error of one task stops only that task", (_, text) => {
    expect(text).toContain("An expected error that belongs to one task stops only that task");
    expect(text).toContain("a task worktree whose");
  });

  test("the reference names the unreadable worktree, the git failure, the warning and the turn-free retry", () => {
    const run = section(REFERENCE, "### Unattended runs");
    expect(run).toContain(
      "a task worktree whose `.ari/config.json`, contract, record, lease lock or git link cannot be read, a failing git command in it (`RunGitFailed`, which every git query that ari runs in a task worktree raises, `revision` and `ancestor` included)",
    );
    expect(run).toContain("`the drafts of the task worktree <worktree> are left out: <cause>`");
    expect(run).toContain("Such a failure spends no agent turn and does not count toward `skippedRuns`");
    expect(run).toContain("an error that is not one of ari's own (a git command in the launch checkout");
    expect(run).toContain("they carry `RunGitFailed` wherever they fail, the launch checkout included");
    expect(run).toContain("carries `RunTaskUnreadable` and names the file");
    expect(run).toContain("and so does any other file that ari cannot read or write while it works on that task");
    expect(run).toContain("Starting a task checks the active pointer of every worktree");
    expect(DESIGN).toContain("or as `RunTaskUnreadable` only when it is a file error");
    expect(DESIGN).not.toContain("only when the task's configuration, contract or record there cannot be read at all");
    expect(run).toContain(
      "Recovery treats a lease whose worktree it cannot read, or whose lock it cannot take, the same way",
    );
    expect(run).not.toContain("Recovery treats a lease that it cannot read or take the same way");
    expect(run).toContain("A failing git command while a task is committed or integrated leaves it `integration`");
  });

  test("the reference gives a remedy that works for a git link whose administrative directory is gone", () => {
    const person = section(REFERENCE, "#### What a person does");
    expect(person).toContain("git cannot mend one whose administrative directory is gone");
    expect(person).toContain("run `git worktree add <worktree> ari/task/<id>` in the main checkout");
    expect(person).not.toContain("`git worktree repair <worktree>` in the main checkout mends a link after a move");
  });

  test.each(PAGES)("the %s says that an interrupt records nothing that it caused", (_, text) => {
    expect(text).toContain("An interrupt records nothing that it caused");
  });

  test("the reference names what an interrupt leaves", () => {
    const run = section(REFERENCE, "### Unattended runs");
    expect(run).toContain("a check, `run.setup`, `git commit` or git command of the queue that the signal stopped");
    expect(run).toContain("A task whose worktree was being created keeps its `creating` lease");
    expect(run).toContain("when the signal stopped `run.setup` after it wrote files that git does not ignore");
    expect(run).toContain("waits up to 2 seconds for that handler first");
    expect(section(REFERENCE, "#### Parallel workers")).toContain(
      "nothing that the signal stopped is recorded as a failure",
    );
  });

  test("every page says how the watch backs off after failed passes instead of ending after three", () => {
    const watching = section(REFERENCE, "#### Watching for new work");
    expect(watching).toContain(
      `min(interval × 2^(n−1), ${WATCH_BACKOFF_CAP_SECONDS}) seconds (60, 120, 240 … ${WATCH_BACKOFF_CAP_SECONDS} with the default interval)`,
    );
    expect(watching).toContain("`<cause>; trying again in <seconds>s`");
    expect(watching).toContain("failed passes never end the watch");
    expect(DESIGN).toContain("A failed pass is retried with a backoff that doubles from one interval up to an hour");
    expect(README).toContain("then after twice as long each time up to an hour");
    for (const [, text] of PAGES) {
      for (const phrase of THREE_STRIKES) expect([phrase, text.includes(phrase)]).toEqual([phrase, false]);
    }
  });

  test("the package guide says that revision and ancestor raise RunGitFailed and clean-ups never call run-queue git", () => {
    expect(AGENTS).toContain("(`revision` and `ancestor` raise it too, for exit codes other than 0 and 1)");
    expect(AGENTS).not.toContain("(except the `revision` and `ancestor` queries)");
    expect(AGENTS).toContain("so a clean-up never calls them");
    expect(AGENTS).toContain("waits for the handler through `haltIfSignalled` first; never rely on that order");
    expect(AGENTS).toContain("`boundary.ts` `withinTask`, which skips only that task");
    expect(AGENTS).toContain("into `RunTaskUnreadable` only when it is a file error, naming the file");
  });
});
