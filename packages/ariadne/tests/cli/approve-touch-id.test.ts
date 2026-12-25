import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { approvalAtPrompt } from "../helpers/approve-prompt";
import {
  blockedTask,
  COMMANDS,
  decisionScreen,
  designStage,
  failure,
  type Prepared,
  recordingModes,
  stateOf,
  taskRecord,
} from "../helpers/approve-tasks";
import { type AriResult, ariWithoutTerminal, testPresence } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import {
  HOLD_ACCEPT,
  HOLD_MARKER,
  TEST_CANCELLED,
  TEST_REASONS_VARIABLE,
  type TestPresence,
} from "../helpers/presence";
import { requireSigning } from "../helpers/signing";

type Refusal = [name: string, prepare: () => Promise<{ argv: string[]; env?: Record<string, string> }>, tag: string];

const CONFIRM = "Confirm with Touch ID.\n";
const REVOKE = "a revoke";
const UNTRUSTED = { ARI_TRUST_CONFIG: "0" };

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

const RESULTS: Record<string, (id: string | null) => { document: object; reason: string }> = {
  [REVOKE]: () => ({ document: { action: "revoked" }, reason: `forget ari's trust record of ${repo.root}` }),
  "a stage approval": (id) => ({
    document: { by: "Ari Tester", id, stage: "design" },
    reason: `approve the design stage of ari task "${id}"`,
  }),
  "an accepted contract": (id) => ({
    document: { id, status: "active" },
    reason: `accept the changed contract of ari task "${id}"`,
  }),
  "an answer": (id) => ({ document: { id, status: "active" }, reason: `answer the question of ari task "${id}"` }),
};

const MODES: [string, () => Promise<Prepared>][] = recordingModes(repo);

const REFUSALS: Refusal[] = [
  [
    "a decision inside an unattended run",
    async () => ({ argv: ["approve", await designStage(repo)], env: { ARI_RUN: "run-1" } }),
    "InsideRun",
  ],
  ["an answer to a task that asked nothing", async () => ({ argv: await unasked() }), "Exit"],
  [
    "a stage approval without git user.name",
    async () => {
      const id = await designStage(repo);
      await repo.git("config", "--unset", "user.name");
      return { argv: ["approve", id] };
    },
    "ApproverUnknown",
  ],
  [
    "a decision that must be signed where git cannot sign",
    async () => {
      requireSigning(repo);
      await repo.commitAll("require signed decisions");
      return { argv: ["approve", await designStage(repo)] };
    },
    "DecisionSigningUnavailable",
  ],
];

function reasons(): string[] {
  const log = join(repo.parent, "reasons.log");
  if (!existsSync(log)) return [];
  return readFileSync(log, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as string);
}

function touchId(presence: TestPresence): Record<string, string> {
  return { ...testPresence(presence), [TEST_REASONS_VARIABLE]: join(repo.parent, "reasons.log") };
}

function overPipes(argv: readonly string[], presence: TestPresence, env = {}): Promise<AriResult> {
  return ariWithoutTerminal(repo, [...argv, "--json"], { env: { ...touchId(presence), ...env }, stdin: "" });
}

async function unasked(): Promise<string[]> {
  return ["approve", await designStage(repo), "--answer", "Plain"];
}

describe("ari approve with Touch ID and piped streams", () => {
  test.each(MODES)("records %s once the dialog is confirmed", async (name, prepare) => {
    const { argv, id } = await prepare();
    const before = stateOf(repo, id);
    const expected = RESULTS[name]?.(id);

    const result = await overPipes(argv, "accept");

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject(expected?.document ?? {});
    expect(result.stderr).toEndWith(`\n\n  ${CONFIRM}`);
    expect(result.stderr).not.toContain("[y/N]");
    expect(reasons()).toEqual([expected?.reason ?? ""]);
    expect(stateOf(repo, id)).not.toEqual(before);
  });

  test.each(MODES)("fails and changes nothing when the dialog of %s is cancelled", async (name, prepare) => {
    const { argv, id } = await prepare();
    const before = stateOf(repo, id);
    const kept = name === REVOKE ? "the trust record was kept" : "nothing was recorded";

    const result = await overPipes(argv, "cancel");

    expect(result.exitCode).toBe(1);
    expect(failure(result)).toMatchObject({
      _tag: "ApproveNotConfirmed",
      message: `Presence was not confirmed with Touch ID: ${TEST_CANCELLED}, so ${kept}`,
    });
    expect(reasons()).toHaveLength(1);
    expect(stateOf(repo, id)).toEqual(before);
  });

  test("lays the screen out as at a terminal, with one line about Touch ID instead of the question", async () => {
    const id = await blockedTask(repo);

    const result = await overPipes(["approve", id, "--answer", "Plain"], "accept");

    const rows = "  Question  Which format?\n  Answer    Plain";
    expect(result.stderr).toBe(decisionScreen("Answer a blocked task", id, rows, CONFIRM));
  });

  test("records nothing when the working tree changes while the dialog is open", async () => {
    const id = await designStage(repo);
    const waiting = await approvalAtPrompt(repo, ["approve", id, "--json"], HOLD_MARKER, touchId("hold"));

    repo.write("src/late.txt", "late\n");
    const result = await waiting.type(`${HOLD_ACCEPT}\n`);

    expect(result.exitCode).toBe(1);
    expect(failure(result)).toMatchObject({
      _tag: "ApproveTaskChanged",
      message: `Task "${id}" changed while the confirmation waited (the working tree changed), so nothing was recorded`,
    });
    expect(taskRecord(repo, id).approvals).toEqual([]);
  });
});

describe("Touch ID is not asked", () => {
  test.each(REFUSALS)("for %s", async (_name, prepare, tag) => {
    const { argv, env } = await prepare();

    const result = await overPipes(argv, "accept", env);

    expect(result.exitCode).toBe(1);
    expect(failure(result)._tag).toBe(tag);
    expect(result.stderr).not.toContain(CONFIRM);
    expect(reasons()).toEqual([]);
  });

  test("to show or to trust the configured commands", async () => {
    repo.write(".ari/config.json", COMMANDS);

    const shown = await overPipes(["approve", "--config"], "accept", UNTRUSTED);
    const granted = await overPipes(["approve", "--config", "--yes"], "accept", UNTRUSTED);

    expect(shown.exitCode).toBe(1);
    expect(JSON.parse(granted.stdout)).toMatchObject({ action: "trusted" });
    expect(reasons()).toEqual([]);
  });
});
