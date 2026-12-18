import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ari } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { UNTRUSTED } from "../helpers/review";
import {
  basicContract,
  queueAgent,
  readyTasks,
  runAll,
  taskOf,
  WRITE_OWN_FILE,
  worktreeOf,
} from "../helpers/run-queue";

const RUN_TIMEOUT_MS = 120_000;

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function marker(name: string): string {
  return join(repo.parent, name);
}

function trustFiles(): string[] {
  const directory = join(repo.parent, "home", ".ari", "trust");
  return existsSync(directory) ? readdirSync(directory) : [];
}

async function blockedOnce(question: string): Promise<void> {
  const blocked = marker("blocked");
  queueAgent(
    repo,
    `if [ ! -e '${blocked}' ]; then : > '${blocked}'; ari task "$id" --block "${question}"; exit 0; fi; ${WRITE_OWN_FILE}`,
  );
  await repo.commitAll("agent");
  await readyTasks(repo, [basicContract("q")]);
}

describe("recovery of a lease whose record goes on but cannot run yet", () => {
  test(
    "asks for the contract approval after a person answers a block and widens the contract, then integrates the task",
    async () => {
      await blockedOnce("May I also touch docs/?");
      const worktree = worktreeOf(repo, "q");
      expect(taskOf((await runAll(repo)).report, "q").outcome).toBe("blocked");
      const contract = join(worktree, ".ari", "tasks", "q.md");
      writeFileSync(contract, readFileSync(contract, "utf8").replace('scope: ["q/**"]', 'scope: ["q/**","docs/**"]'));
      expect((await ari(repo, ["approve", "q", "--answer", "Yes, docs/ too"], { cwd: worktree })).exitCode).toBe(0);

      const second = await runAll(repo);

      expect(taskOf(second.report, "q")).toMatchObject({
        action: { command: 'ari approve q --contract --reason "<text>"', cwd: worktree },
        outcome: "waiting",
      });
      const accepted = await ari(repo, ["approve", "q", "--contract", "--reason", "Widened to docs/"], {
        cwd: worktree,
      });
      expect(accepted.exitCode).toBe(0);

      const third = await runAll(repo);

      expect(third.exitCode).toBe(0);
      expect(taskOf(third.report, "q").outcome).toBe("integrated");
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "asks for ari approve --config when the answered task's worktree lost its trust, then integrates the task",
    async () => {
      await blockedOnce("Which API?");
      const worktree = worktreeOf(repo, "q");
      expect((await ari(repo, ["approve", "--config", "--yes"], { env: UNTRUSTED })).exitCode).toBe(0);
      const launchTrust = trustFiles();
      expect(taskOf((await runAll(repo, { env: UNTRUSTED })).report, "q").outcome).toBe("blocked");
      const answered = await ari(repo, ["approve", "q", "--answer", "The new one"], { cwd: worktree, env: UNTRUSTED });
      expect(answered.exitCode).toBe(0);
      const carried = trustFiles().filter((name) => !launchTrust.includes(name));
      expect(carried).toHaveLength(1);
      for (const name of carried) rmSync(join(repo.parent, "home", ".ari", "trust", name));

      const second = await runAll(repo, { env: UNTRUSTED });

      expect(taskOf(second.report, "q")).toMatchObject({
        action: { command: "ari approve --config", cwd: worktree },
        outcome: "waiting",
      });
      expect(taskOf(second.report, "q").reason).toContain(worktree);
      const trusted = await ari(repo, ["approve", "--config", "--yes"], { cwd: worktree, env: UNTRUSTED });
      expect(trusted.exitCode).toBe(0);

      const third = await runAll(repo, { env: UNTRUSTED });

      expect(taskOf(third.report, "q").outcome).toBe("integrated");
    },
    RUN_TIMEOUT_MS,
  );
});
