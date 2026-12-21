import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  hiddenLocationMessage,
  leftModulesReason,
  missingLocationReason,
  modulesInspection,
  submoduleRefusal,
} from "../../src/services/run-queue/actions";

const PACKAGE = join(import.meta.dir, "..", "..");
const ROOT = join(PACKAGE, "..", "..");
const REFERENCE = readFileSync(join(PACKAGE, "docs", "reference.md"), "utf8");
const DESIGN = readFileSync(join(PACKAGE, "docs", "design.md"), "utf8");
const README = readFileSync(join(PACKAGE, "README.md"), "utf8");
const AGENTS = readFileSync(join(PACKAGE, "AGENTS.md"), "utf8");
const SECURITY = readFileSync(join(ROOT, "SECURITY.md"), "utf8");
const INSPECTION = "git -C <worktree> submodule foreach 'git status --short; git log --oneline HEAD --not --remotes'";
const DELETED_BRANCH = "if it was deleted, or you no longer need the work in it, ";
const LOCK_KEYS = ["version", "run", "pid", "host", "processSpace", "start", "root", "branch", "startedAt"];

function section(text: string, heading: string): string {
  const start = text.indexOf(`\n${heading}\n`);
  if (start === -1) throw new Error(`no section ${heading}`);
  const rest = text.slice(start + heading.length + 2);
  const end = rest.search(/\n#{2,4} /);
  return end === -1 ? rest : rest.slice(0, end);
}

describe("the documentation of a run that cleans up only its own worktrees and locks", () => {
  test("the reference lists processSpace among lock.json's keys and states the lock rule", () => {
    const state = section(REFERENCE, "#### Run state");
    const row = state.split("\n").find((line) => line.startsWith("| `lock.json` |"));
    expect(row).toContain(LOCK_KEYS.map((key) => `\`${key}\``).join(", "));
    expect(state).toContain(
      "`processSpace` in `lock.json` is the sha256 of a fixed prefix with the kernel's boot id and the process's pid namespace: on Linux `/proc/sys/kernel/random/boot_id` and the target of `/proc/self/ns/pid`, on macOS `kern.bootsessionuuid`, read through `/usr/sbin/sysctl`",
    );
    expect(state).toContain("It never holds the raw values, and it is `null` when they cannot be read.");
    expect(state).toContain(
      "A lock is this machine's when both `processSpace` values are present and equal, because equal values prove one process table; otherwise it is judged exactly as before, by its host name.",
    );
    expect(state).toContain("different or missing `processSpace` values never outweigh different host names");
    expect(state).toContain("A lock written by ari 0.10 has no `processSpace` and is judged by its host name alone.");
    expect(REFERENCE).not.toContain("taken over when its process is gone on this host");
    expect(REFERENCE).toContain("an equal `processSpace`, or else the same host name");
  });

  test("the reference describes the targeted removal and the missing-location rule with the texts ari prints", () => {
    const run = section(REFERENCE, "#### How a lease moves on");
    expect(run).toContain(
      "A lease whose worktree directory is gone, such as one a person deleted, loses only that worktree's registration.",
    );
    expect(run).toContain(
      "Then ari runs `git worktree remove <worktree>` when `git worktree list --porcelain` still names the path, and nothing at all when it does not",
    );
    expect(run).toContain("ari never runs `git worktree prune`");
    expect(run).toContain(
      "It removes a registration only while the directory that held the worktree (its `run.worktrees` location) exists.",
    );
    expect(run).toContain(
      `\`${missingLocationReason("<location>", { locked: false, modules: null, path: "<worktree>" }, "<root>")}\``,
    );
    const withModules = missingLocationReason(
      "<location>",
      { locked: false, modules: "<modules>", path: "<worktree>" },
      "<root>",
    );
    expect(run).toContain(`\`${withModules.slice(withModules.indexOf(DELETED_BRANCH))}\``);
    expect(run).toContain(`'${modulesInspection("<modules>")}'`);
    expect(run).toContain(
      "The inspection passes `--work-tree=.` because each submodule repository's own configuration still points its work tree into the deleted worktree",
    );
    expect(run).toContain(
      "with the same note before the removal for each of them whose administrative directory holds `modules`",
    );
    expect(run).toContain(`\`${hiddenLocationMessage("<location>", ["<worktree>"])}\``);
    expect(run).toContain(`\`${submoduleRefusal("<git's message>", "<worktree>", false)}\``);
    expect(run).toContain(`\`${submoduleRefusal("<git's message>", "<worktree>", true)}\``);
    expect(run).toContain(`\`${leftModulesReason("<worktree>", "<modules>", false, "<root>")}\``);
    expect(run).toContain("No git call of ari passes `--force` to `git worktree remove` of a task worktree.");
    expect(REFERENCE).not.toContain("no git call of ari passes `--force` to `git worktree remove`.");
    expect(run).toContain(
      "it stops a group that it can prove it started (`agent-stopped`), and while a member of the group still lives the lease stays `leftover` and nothing is removed",
    );
    expect(run).toContain(
      "a start that cannot create the location, because the directory above it is missing or not writable, skips only that task with `the worktree location <location> cannot be created: <cause>`",
    );
    expect(run).toContain(
      "On Linux the mount point of a volume that is not mounted stays as an empty directory, so a `run.worktrees` that names the mount point itself looks present",
    );
    expect(run).toContain(
      "set `run.worktrees` to a subdirectory of the volume, or keep the volume mounted while runs go",
    );
    const person = section(REFERENCE, "#### What a person does");
    expect(person).toContain("the worktrees location is missing while git still lists the task's worktree");
    expect(person).toContain(INSPECTION);
    expect(person).toContain("`git worktree remove --force <worktree>`");
    expect(person).toContain(`\`${modulesInspection("<modules>")}\` lists the commits`);
    expect(person).toContain(
      `when \`reason\` notes that the removal also deletes a worktree's submodule repositories, check them first with the \`${modulesInspection("<modules>")}\` it names`,
    );
    expect(REFERENCE).not.toContain("git --git-dir=<modules>/<name> log");
  });

  test("the design states the lock rule, the targeted removal and the submodule case", () => {
    const run = section(DESIGN, "## Unattended runs");
    expect(run).toContain("`lock.json` records `processSpace`");
    expect(run).toContain(
      "A lock counts as this machine's when both `processSpace` values are present and equal, which proves one process table, and otherwise exactly as before by its host name",
    );
    expect(run).toContain("ari never runs `git worktree prune`");
    expect(run).toContain("It removes a registration only while the directory that held the worktree exists");
    expect(run).toContain("A worktree whose submodules `run.setup` initialised, which git removes only with `--force`");
    expect(run).toContain(
      "recovery settles the lease's agent group exactly as for a worktree that is there: it stops a group that it can prove, and keeps the lease `leftover` while a member of the group lives",
    );
    expect(run).toContain(
      "It keeps the registration while the worktree's administrative directory holds the repositories of submodules that `run.setup` initialised",
    );
    expect(run).toContain(
      "because that directory lives in the main checkout's git directory, it names them too when the whole location is gone",
    );
    expect(DESIGN).toContain("`processSpace` (a hash of the boot id and the pid namespace)");
  });

  test("the README, the package guide and the security policy follow", () => {
    expect(README).toContain(
      "A `run.setup` that initialises submodules (`git submodule update --init`) leaves each integrated task's worktree for a person to remove",
    );
    expect(README).toContain(
      "a lease of a task that was skipped records `skippedRuns`, and a run report can list the recovered kind `restarted`; ari 0.10 cannot read such a lock, lease or report, so upgrade every copy of ari that reads the clone's run directory together",
    );
    expect(README).toContain("the next run removes only that worktree's registration, never with `git worktree prune`");
    expect(README).toContain("which ari never passes to a task worktree");
    expect(README).toContain("`run.setup` commands join the trust subject, so `ari approve --config` shows them.");
    expect(README).toContain(
      "While the worktrees location is missing and git still lists a worktree there, as on a volume that is not mounted, it keeps the task's lease, removes nothing and starts no task there until the location is back or you remove the registration.",
    );
    expect(README).toContain(
      "Deleting the location leaves the submodule repositories in the main checkout's git directory, and the report names them before the removal command, because removing the registration deletes them.",
    );
    expect(README).toContain("check them first with the `git --git-dir=… --work-tree=. log …` command it names");
    expect(AGENTS).toContain("`process-space.ts`");
    expect(AGENTS).toContain(
      "which counts the lock as this machine's when both values are present and equal, whatever the host names; a different or missing value never outweighs a different host name",
    );
    expect(AGENTS).not.toContain("which only proves a shared process table and never outweighs a different host name");
    expect(AGENTS).toContain("never `git worktree prune`");
    expect(SECURITY).toContain(
      "records `processSpace`, a sha256 of a fixed prefix with the kernel's boot id and the pid namespace, never the raw values",
    );
  });
});

describe("the documentation of an agent group that no lease recorded", () => {
  test("the design and the reference say that recovery can neither prove nor stop it and goes on beside it", () => {
    expect(section(DESIGN, "## Unattended runs")).toContain(
      "This holds only for a group that the lease recorded: a run that dies after it started an agent but before the lease recorded the agent's group (its pid, process group and start token) leaves a group that no lease names, so recovery, in the next run or in the supervisor of a worker that died, and a person's `ari run` that takes the worktree over cannot prove that group, neither signal it nor report it as `agent-stopped`, `leftover` or `kept`, and go on with the task while that group may still run, resuming with the interrupted line a `running` lease whose task is still active and not waiting for a person, or starting the task afresh once a deleted worktree's registration is removed.",
    );
    expect(section(REFERENCE, "#### How a lease moves on")).toContain(
      "Both hold only for a group that the lease records: a run that dies after it started an agent but before the lease recorded the agent's group (its pid, process group and start token) leaves a group that no lease names, so recovery, whether the worktree is there or gone, and a person's `ari run` that takes the worktree over cannot prove that group, neither signal it nor report it (no `agent-stopped`, `agent-gone` or `pid-reused` entry, no `leftover` state and no `kept` entry names it), and go on with the task while that group may still run: a `running` lease whose worktree is there and whose task is still active and not waiting for a person is resumed with the interrupted line, and one whose worktree is gone goes on to the removal below, after which the task starts afresh beside that group.",
    );
  });
});
