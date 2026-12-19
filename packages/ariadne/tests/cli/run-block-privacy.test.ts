import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { TaskRecord } from "../../src/domain/types";
import { ari, ariJson } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { editConfig } from "../helpers/run";
import { basicContract, queueAgent, readyTasks, runAll, taskOf, WRITE_OWN_FILE } from "../helpers/run-queue";

type Failure = { error: { _tag: string; message: string } };

const RUN_TIMEOUT_MS = 240_000;
const ID = "k";
const TREES = "home/alice/trees";
const HOME_PATH = "/home/alice/";
const BLOCKED_TURNS = 2;
const BREAK_CONFIG = "echo '{' > .ari/config.json";
const PRIVATE_TAG = "PrivateDataRefused";
const part = (...pieces: string[]): string => pieces.join("");
const SECRET_VALUE = part("Sup3r", "Secret", "Value");
const CLEAN_ANSWER = "The configuration is restored";

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function worktree(): string {
  return join(repo.root, TREES, ID);
}

function recordOf(): TaskRecord {
  return JSON.parse(readFileSync(join(worktree(), ".ari", "tasks", `${ID}.json`), "utf8")) as TaskRecord;
}

async function restoreConfig(): Promise<void> {
  await repo.gitIn(worktree(), "checkout", "--", ".ari/config.json");
}

async function blockedByTheRun(): Promise<string> {
  const counter = join(repo.parent, "turn-count");
  queueAgent(
    repo,
    [
      `n=$(cat '${counter}' 2>/dev/null || echo 0); n=$((n+1)); echo $n > '${counter}'`,
      `if [ $n -le ${BLOCKED_TURNS} ]; then ${BREAK_CONFIG}; exit 0; fi`,
      WRITE_OWN_FILE,
    ].join("; "),
  );
  repo.write(".gitignore", "/home/\n");
  editConfig(repo, (config) => {
    config.run = { worktrees: TREES };
  });
  await repo.commitAll("agent");
  await readyTasks(repo, [basicContract(ID)]);
  expect(taskOf((await runAll(repo)).report, ID).outcome).toBe("skipped");
  await restoreConfig();
  const blocked = taskOf((await runAll(repo)).report, ID);
  expect(blocked.outcome).toBe("blocked");
  return blocked.reason ?? "";
}

describe("a block that ari run --all writes itself", () => {
  test(
    "keeps private data out of the committed record, in its question and in the answer that stays a task note",
    async () => {
      const reason = await blockedByTheRun();

      expect(reason).toContain(`Fix the cause in ${worktree()} and answer`);
      const blocked = recordOf();
      expect(blocked.history.findLast((event) => event.type === "blocked")?.by).toBe("ari run");
      expect(blocked.question).toContain(`Task "${ID}" was skipped in ${BLOCKED_TURNS} runs in a row`);
      expect(blocked.question).toContain("~/trees/k and answer");
      expect(blocked.question).not.toContain(HOME_PATH);
      await restoreConfig();

      const refused = await ari(
        repo,
        ["approve", ID, "--answer", `Use https://deploy:${SECRET_VALUE}@registry.example.com/ again`, "--json"],
        { cwd: worktree() },
      );

      expect(refused.exitCode, refused.stderr).toBe(1);
      expect((JSON.parse(refused.stdout) as Failure).error._tag).toBe(PRIVATE_TAG);
      expect(recordOf().status).toBe("blocked");

      const answered = await ariJson<{ knowledgeId: string | null; status: string }>(
        repo,
        ["approve", ID, "--answer", CLEAN_ANSWER],
        { cwd: worktree() },
      );

      expect(answered).toMatchObject({ knowledgeId: null, status: "active" });
      expect(recordOf().notes.at(-1)).toMatchObject({ promoted: false, text: CLEAN_ANSWER });
    },
    RUN_TIMEOUT_MS,
  );
});
