import { describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { repositoryDirectory } from "../../src/services/git-locations";
import { repositoryRecordPath } from "../../src/services/trust/repository";
import {
  acceptOverPipes,
  answerAndStage,
  askedReasons,
  edit,
  FIRST_ANSWER,
  listInbox,
  propose,
  proposedAnswers,
  recordIn,
  reported,
  UNTRUSTED,
  untrustedCommands,
  widenScope,
} from "../helpers/approve-batch";
import { gitThatActsOnce, refusal, replacing, SIGNER_REFUSED, signerThat } from "../helpers/approve-signer";
import { failure, REASON, trustFiles } from "../helpers/approve-tasks";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { FLOW_TIMEOUT_MS, signaturesOf, signingRepo, withoutAgent } from "../helpers/signing";

type Batch = { codes: string[]; first: string; second: string; side: string };

const FAILURE_EXIT = 1;
const FIRST_TURN = 1;
const SECOND_TURN = 2;
const POLL_MS = 10;

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

async function signedBatch(): Promise<Batch> {
  await signingRepo(repo);
  await repo.commitAll("require signed decisions");
  const { codes, first, second, side } = await proposedAnswers(repo);
  widenScope(repo, first);
  const contract = await propose(repo, first, "--contract", "--reason", REASON);
  const answer = await propose(repo, first, "--answer", FIRST_ANSWER);
  return { codes: [contract, answer, codes[1]], first, second, side };
}

function trustLock(): string {
  const home = process.env.HOME;
  process.env.HOME = join(repo.parent, "home");
  try {
    return `${repositoryRecordPath(repositoryDirectory(repo.root) ?? "")}.lock`;
  } finally {
    process.env.HOME = home;
  }
}

describe("a batch whose recording fails halfway", () => {
  test("without signing, never approves files that changed while ari recorded the decision before", async () => {
    const { codes, first, second, side } = await answerAndStage(repo);
    const record = join(repo.root, ".ari", "tasks", `${first}.json`);
    const env = gitThatActsOnce(repo, `grep -q '"status": "active"' '${record}'`, `echo late > '${side}/late.txt'`);

    const result = await acceptOverPipes(repo, codes, { env });

    expect(readFileSync(join(side, "late.txt"), "utf8")).toBe("late\n");
    expect(result.exitCode, result.stderr).toBe(FAILURE_EXIT);
    const report = reported(result);
    expect(report.map(({ kind, outcome }) => [kind, outcome])).toEqual([
      ["answer", "recorded"],
      ["stage", "failed"],
    ]);
    expect(report[1]?.error?._tag).toBe("ApproveTaskChanged");
    expect(report[1]?.error?.message).toContain("the working tree changed");
    expect(recordIn(side, second).approvals).toEqual([]);
  });

  test(
    "keeps the first decision, records nothing further and reports each one as JSON",
    async () => {
      const { codes, first, second, side } = await signedBatch();
      await signerThat(repo, SECOND_TURN, refusal());

      const result = await acceptOverPipes(repo, codes, { env: withoutAgent(repo) });

      expect(result.exitCode, result.stderr).toBe(FAILURE_EXIT);
      const report = reported(result);
      expect(report.map(({ kind, outcome, task }) => [kind, task, outcome])).toEqual([
        ["contract", first, "recorded"],
        ["answer", first, "failed"],
        ["answer", second, "not-reached"],
      ]);
      expect(report.map(({ error }) => error)).toEqual([
        null,
        { _tag: expect.any(String), hint: expect.any(String), message: expect.stringContaining(SIGNER_REFUSED) },
        null,
      ]);
      expect(askedReasons(repo)).toHaveLength(1);
      expect(recordIn(repo.root, first).status).toBe("blocked");
      expect(signaturesOf(recordIn(repo.root, first))).toHaveLength(1);
      expect(recordIn(side, second).status).toBe("blocked");
      expect(signaturesOf(recordIn(side, second))).toEqual([]);
    },
    FLOW_TIMEOUT_MS,
  );

  test(
    "says the same in text, and the list shows afterwards what still waits",
    async () => {
      const { codes, first, second } = await signedBatch();
      await signerThat(repo, SECOND_TURN, refusal());

      const result = await acceptOverPipes(repo, codes, { env: withoutAgent(repo), text: true });

      expect(result.exitCode).toBe(FAILURE_EXIT);
      const lines = result.stdout.split("\n");
      expect(lines.slice(0, 3)).toEqual([
        "✓ Contract accepted",
        `  ${first}`,
        `✗ Not recorded: the answer to ${first}`,
      ]);
      expect(result.stdout).toContain(SIGNER_REFUSED);
      expect(result.stdout).toEndWith(`- Not recorded, because the one before it failed: the answer to ${second}\n`);
      const { items } = await listInbox(repo);
      expect(items.map(({ kind, task }) => [kind, task])).toEqual([
        ["answer", first],
        ["answer", second],
      ]);
    },
    FLOW_TIMEOUT_MS,
  );

  test(
    "stops at a task that changed after the confirmation, once the earlier ones are recorded",
    async () => {
      const { codes, first, second, side } = await signedBatch();
      const record = join(side, ".ari", "tasks", `${second}.json`);
      await signerThat(repo, FIRST_TURN, replacing(record, "Which markup?", "Which colour?"));

      const result = await acceptOverPipes(repo, codes, { env: withoutAgent(repo) });

      expect(result.exitCode).toBe(FAILURE_EXIT);
      const report = reported(result);
      expect(report.map(({ outcome }) => outcome)).toEqual(["recorded", "recorded", "failed"]);
      expect(report[2]?.error?._tag).toBe("ApproveTaskChanged");
      expect(report[2]?.error?.message).toContain("this decision was not recorded");
      expect(recordIn(repo.root, first).status).toBe("active");
      expect(recordIn(side, second).status).toBe("blocked");
    },
    FLOW_TIMEOUT_MS,
  );

  test(
    "never answers a question that replaced the shown one while the contract of its task was signed",
    async () => {
      const { codes, first } = await signedBatch();
      const record = join(repo.root, ".ari", "tasks", `${first}.json`);
      await signerThat(repo, FIRST_TURN, replacing(record, "Which format?", "Which colour?"));

      const result = await acceptOverPipes(repo, codes, { env: withoutAgent(repo) });

      expect(result.exitCode).toBe(FAILURE_EXIT);
      const report = reported(result);
      expect(report.map(({ kind, outcome }) => [kind, outcome])).toEqual([
        ["contract", "recorded"],
        ["answer", "failed"],
        ["answer", "not-reached"],
      ]);
      expect(report[1]?.error?._tag).toBe("ApproveTaskChanged");
      expect(report[1]?.error?.message).toContain("it was asked another question");
      expect(recordIn(repo.root, first)).toMatchObject({ question: "Which colour?", status: "blocked" });
    },
    FLOW_TIMEOUT_MS,
  );

  test("reports a recorded decision as recorded when only its proposal cannot be removed", async () => {
    const { codes, first } = await answerAndStage(repo);
    const record = join(repo.root, ".ari", "tasks", `${first}.json`);
    const env = gitThatActsOnce(repo, `grep -q '"status": "active"' '${record}'`, "exit 1");

    const result = await acceptOverPipes(repo, codes.slice(0, 1), { env });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(reported(result).map(({ outcome }) => outcome)).toEqual(["recorded"]);
    expect(result.stderr).toContain(`but its proposal ${first}.answer.json could not be removed`);
  });

  test("says which commands stayed untrusted when they changed after the first ones were trusted", async () => {
    await repo.commitAll("before the side worktree");
    const side = join(repo.parent, "side");
    await repo.git("worktree", "add", "--quiet", side, "-b", "side");
    const sideConfig = join(side, ".ari", "config.json");
    untrustedCommands(repo);
    writeFileSync(sideConfig, repo.read(".ari/config.json").replace("true", "false"));
    const { items } = await listInbox(repo, UNTRUSTED);
    const lock = trustLock();
    mkdirSync(dirname(lock), { recursive: true });
    writeFileSync(lock, `${process.pid}`);

    const accepting = acceptOverPipes(
      repo,
      items.map(({ code }) => code ?? ""),
      { env: UNTRUSTED },
    );
    while (trustFiles(repo).length === 0) await Bun.sleep(POLL_MS);
    edit(sideConfig, "false", "echo");
    rmSync(lock);
    const result = await accepting;

    const report = reported(result);
    expect(report.map(({ outcome }) => outcome)).toEqual(["recorded", "failed"]);
    expect(report[1]?.error?._tag).toBe("TrustedCommandsChanged");
    expect(report[1]?.error?.message).toContain("this decision was not recorded");
  });

  test(
    "fails with its own error when the first decision is the one that fails",
    async () => {
      const { codes, first, second, side } = await signedBatch();
      await signerThat(repo, FIRST_TURN, refusal());

      const result = await acceptOverPipes(repo, codes, { env: withoutAgent(repo) });

      expect(result.exitCode).toBe(FAILURE_EXIT);
      expect(failure(result).message).toContain(SIGNER_REFUSED);
      expect(signaturesOf(recordIn(repo.root, first))).toEqual([]);
      expect(recordIn(side, second).status).toBe("blocked");
    },
    FLOW_TIMEOUT_MS,
  );
});
