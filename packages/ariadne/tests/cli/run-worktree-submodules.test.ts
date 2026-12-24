import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { exitCodeOf } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { editConfig } from "../helpers/run";
import {
  basicContract,
  gitShim,
  type QueueReport,
  queueAgent,
  readLeaseFile,
  readyTasks,
  runAll,
  shimmedEnv,
  taskOf,
  WRITE_OWN_FILE,
  worktreeOf,
} from "../helpers/run-queue";

const RUN_TIMEOUT_MS = 180_000;
const ALLOW_FILE = "protocol.file.allow=always";
const LIBRARY = "library";
const FORCED_REMOVAL = /worktree remove.*(^| )(--force|-f)( |$)/;
const SUBMODULE_SETUP = ["git", "-c", ALLOW_FILE, "submodule", "update", "--init", "--quiet"];
const LOCAL_ONLY = "local-only";
const QUOTED_INSPECTION = /check each with '([^']+)'/;

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function blockingScript(): string {
  const blocked = join(repo.parent, "blocked");
  const commit = `git -C ${LIBRARY} -c user.name=Ari -c user.email=ari@example.test commit --quiet -m ${LOCAL_ONLY}`;
  return `if [ ! -e '${blocked}' ]; then : > '${blocked}'; echo local > ${LIBRARY}/local.txt; git -C ${LIBRARY} add local.txt; ${commit}; ari task a --block "Which library?"; exit 0; fi; ${WRITE_OWN_FILE}`;
}

function modulesInspection(modules: string): string {
  return `git --git-dir=${modules}/<name> --work-tree=. log --oneline HEAD --not --remotes`;
}

function runQuotedInspection(reason: string | undefined): { exitCode: number; output: string } {
  const command = (QUOTED_INSPECTION.exec(reason ?? "")?.[1] ?? "").replace("<name>", LIBRARY);
  const result = Bun.spawnSync(["sh", "-c", command], { cwd: repo.root, stderr: "pipe", stdout: "pipe" });
  return { exitCode: exitCodeOf(result), output: `${result.stdout.toString()}${result.stderr.toString()}` };
}

async function registrations(): Promise<string> {
  return repo.git("worktree", "list", "--porcelain");
}

async function withSubmodule(setup: string[][] = [], script = WRITE_OWN_FILE): Promise<void> {
  const library = join(repo.parent, LIBRARY);
  mkdirSync(library);
  await repo.gitIn(library, "init", "--quiet", "--initial-branch", "main");
  writeFileSync(join(library, "lib.txt"), "lib\n");
  await repo.gitIn(library, "add", "lib.txt");
  await repo.gitIn(
    library,
    "-c",
    "user.name=Ari Tester",
    "-c",
    "user.email=ari@example.test",
    "commit",
    "--quiet",
    "-m",
    LIBRARY,
  );
  await repo.git("-c", ALLOW_FILE, "submodule", "add", "--quiet", library, LIBRARY);
  editConfig(repo, (config) => {
    config.run = { setup: [SUBMODULE_SETUP, ...setup] };
  });
  queueAgent(repo, script);
  await repo.commitAll("library and agent");
  await readyTasks(repo, [basicContract("a")]);
}

function inspection(worktree: string): string {
  return `git -C ${worktree} submodule foreach 'git status --short; git log --oneline HEAD --not --remotes'`;
}

function keptReason(report: QueueReport, worktree: string): string | undefined {
  return report.kept.find((entry) => entry.worktree === worktree)?.reason;
}

function expectSubmoduleKept(report: QueueReport, worktree: string): void {
  const reason = keptReason(report, worktree);
  expect(reason).toContain("git keeps a worktree whose submodules were initialised");
  expect(reason).toContain("working trees containing submodules cannot be moved or removed");
  expect(reason).toContain(inspection(worktree));
  expect(reason).toContain(`'git worktree remove --force ${worktree}' in ${repo.root}`);
}

describe("a task worktree whose run.setup initialised submodules", () => {
  test(
    "is integrated and kept with the cause, the inspection and the removal command on every run, never forced",
    async () => {
      await withSubmodule();
      const worktree = worktreeOf(repo, "a");
      const shim = gitShim(repo);

      const first = await runAll(repo, { env: shimmedEnv(repo, shim) });

      expect(taskOf(first.report, "a").outcome).toBe("integrated");
      expect(existsSync(join(worktree, LIBRARY, "lib.txt"))).toBe(true);
      expectSubmoduleKept(first.report, worktree);

      const second = await runAll(repo, { env: shimmedEnv(repo, shim) });

      expect(second.report.state).toBe("finished");
      expectSubmoduleKept(second.report, worktree);
      expect(taskOf(second.report, "a").reason).toContain("git keeps a worktree whose submodules were initialised");
      const removals = shim.calls().filter((call) => call.args.includes("worktree remove"));
      expect(removals.length).toBeGreaterThan(1);
      expect(removals.filter((call) => FORCED_REMOVAL.test(call.args))).toEqual([]);
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "names git's lock refusal, not the submodules, for a locked worktree, with the inspection and the unlock",
    async () => {
      await withSubmodule([["git", "worktree", "lock", "--reason", "portable", "."]]);
      const worktree = worktreeOf(repo, "a");

      const first = await runAll(repo);

      expect(taskOf(first.report, "a").outcome).toBe("integrated");
      const reason = keptReason(first.report, worktree);
      expect(reason).not.toContain("git keeps a worktree whose submodules were initialised");
      expect(reason).toContain(
        `; its submodules were initialised too; check their state and the commits that exist only there with "${inspection(worktree)}"`,
      );
      expect(reason).toContain(
        `'git worktree unlock ${worktree}' and then 'git worktree remove --force ${worktree}' in ${repo.root}`,
      );
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "keeps the registration of a deleted worktree while its git directory holds the submodule repositories",
    async () => {
      await withSubmodule([], blockingScript());
      const worktree = worktreeOf(repo, "a");
      expect(taskOf((await runAll(repo)).report, "a").outcome).toBe("blocked");
      const modules = join(repo.root, ".git", "worktrees", "a", "modules");
      expect(existsSync(join(modules, LIBRARY))).toBe(true);
      rmSync(worktree, { force: true, recursive: true });

      const next = await runAll(repo);

      expect(next.report.state).toBe("finished");
      expect(readLeaseFile(repo, "a")).toMatchObject({ state: "skipped", worktree });
      const reason = keptReason(next.report, worktree);
      expect(reason).toContain(
        `the worktree directory ${worktree} is gone, but git keeps the submodules that were initialised there in ${modules}`,
      );
      expect(reason).toContain(`check each with '${modulesInspection(modules)}'`);
      expect(reason).toContain(`remove the registration with 'git worktree remove ${worktree}' in ${repo.root}`);
      const inspected = runQuotedInspection(reason);
      expect(inspected.exitCode).toBe(0);
      expect(inspected.output).toContain(LOCAL_ONLY);
      expect(existsSync(join(modules, LIBRARY))).toBe(true);
      expect(await registrations()).toContain(`worktree ${worktree}\n`);
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "names the submodule repositories that a removal would delete when the whole worktrees location was deleted",
    async () => {
      await withSubmodule([], blockingScript());
      const worktree = worktreeOf(repo, "a");
      const location = dirname(worktree);
      expect(taskOf((await runAll(repo)).report, "a").outcome).toBe("blocked");
      await readyTasks(repo, [basicContract("b")]);
      const modules = join(repo.root, ".git", "worktrees", "a", "modules");
      rmSync(location, { force: true, recursive: true });

      const next = await runAll(repo);

      expect(next.report.state).toBe("finished");
      expect(readLeaseFile(repo, "a")).toMatchObject({ state: "skipped", worktree });
      const warning = `note that removing the registration of ${worktree} also deletes ${modules}, where git keeps the submodules that were initialised there, which may hold commits that exist nowhere else; check each with '${modulesInspection(modules)}', keep what you need, then remove`;
      const reason = keptReason(next.report, worktree);
      expect(reason).toContain(
        `the worktree location ${location} is missing, so ari keeps the registration of ${worktree}`,
      );
      expect(reason).toContain(warning);
      const b = taskOf(next.report, "b");
      expect(b.outcome).toBe("skipped");
      expect(b.reason).toContain(`the worktree location ${location} is missing while git still lists the worktree`);
      expect(b.reason).toContain(warning);
      const inspected = runQuotedInspection(reason);
      expect(inspected.exitCode).toBe(0);
      expect(inspected.output).toContain(LOCAL_ONLY);
      expect(existsSync(join(modules, LIBRARY))).toBe(true);
      expect(await registrations()).toContain(`worktree ${worktree}\n`);
    },
    RUN_TIMEOUT_MS,
  );
});
