import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Exit, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { PROMPT_PLACEHOLDER } from "../../domain/agents-config";
import { startCommand } from "../../domain/commands";
import { sha256Hex } from "../../domain/hash";
import { questionDetail, type ReviewSummaryKind, reviewSummary } from "../../domain/outcomes";
import { reviewLimit, reviewLimitDetail } from "../../domain/review-limit";
import type { AriConfig, CheckEvidence, GateResult, Task } from "../../domain/types";
import { type PathEnvironment, withAbsolutePath } from "../absolute-path";
import { type AgentInvocation, agentArgv, agentEnvironment, runAgentProcess, selectAgent } from "../agent-process";
import { withBaseWorktree } from "../base-worktree";
import { gateResult } from "../evidence";
import { runGit, splitNul, treeHash } from "../repo";
import { type Ledger, reviewRecorder } from "../run-ledger/ledger";
import { textTail } from "../runner";
import { contractFile } from "../store";
import { requireTrustedConfig } from "../trust/guard";
import { CHECK_VARIABLE } from "../update/enabled";
import { ANSWERS_KEY } from "./argus-answers";
import {
  type ArgusEvidenceInput,
  type ArgusSummary,
  argusLines,
  collectArgusEvidence,
  summarise,
} from "./argus-evidence";
import { offeredIds } from "./argus-offer";
import { ARI_WRITES, requireUnchangedTree, watchedTree } from "./argus-state";
import { sendVerdicts } from "./argus-verdicts";
import { requireCopyOutside, withholdAgentConfig } from "./copy";
import { copyGit, copySettings, settingArguments } from "./copy-git";
import { withIsolatedRepository } from "./isolated-repository";
import { peopleAnswers, reviewPrompt } from "./prompt";
import { storedReview } from "./stored";
import { blockingFindings, describeFinding, parseVerdict, type ReviewFinding, type VerdictName } from "./verdict";

export type ArgusRequest = Pick<ArgusEvidenceInput, "argus" | "explicit" | "notify" | "verdictsExplicit">;
export type ReviewTarget = {
  root: string;
  config: AriConfig;
  task: Task;
  contractText: string;
  stage: string;
  argus?: ArgusRequest;
  ledger?: Ledger | null;
};
export type ReviewOutcome = {
  agent: string;
  model: string | null;
  ok: boolean;
  verdict: VerdictName | null;
  question: string | null;
  findings: ReviewFinding[];
  problems: string[];
  exitCode: number;
  timedOut: boolean;
  durationMs: number;
  evidence: CheckEvidence;
  argus?: ArgusSummary;
};

const SNAPSHOT_IDENTITY = {
  GIT_AUTHOR_DATE: "@0 +0000",
  GIT_AUTHOR_EMAIL: "ari@localhost",
  GIT_AUTHOR_NAME: "ari",
  GIT_COMMITTER_DATE: "@0 +0000",
  GIT_COMMITTER_EMAIL: "ari@localhost",
  GIT_COMMITTER_NAME: "ari",
};
const DIFF_OPTIONS = ["--no-color", "--no-ext-diff", "--no-textconv", "--no-renames"];
const OUTSIDE_REVIEW = ARI_WRITES.map((glob) => `:(glob,exclude)${glob}`);
const REVIEW_CHECK_PREFIX = "review:";
const UPDATE_CHECK_OFF = "0";

export async function agentReviewGate(target: Omit<ReviewTarget, "contractText">): Promise<GateResult> {
  const { config, root, task } = target;
  const { agent, model } = config.review;
  const invocation = selectAgent(config, { agent, model, role: "review", route: null });
  const contractText = readFileSync(join(root, contractFile(task.contract.id)), "utf8");
  const stored = await storedReview(root, task, target.stage, invocation);
  if (stored !== null) return stored;
  const { argus } = config.review;
  const { kind, outcome } = await classifiedReview(
    { ...target, contractText, ...(argus === undefined ? {} : { argus: { argus, explicit: false } }) },
    invocation,
  );
  const argusDetails = outcome.argus === undefined ? [] : argusLines(outcome.argus);
  const question = outcome.question === null ? [] : [questionDetail(outcome.question)];
  const details =
    kind === "unavailable"
      ? [...outcome.problems, ...argusDetails]
      : [...question, ...outcome.problems, ...outcome.findings.map(describeFinding), ...argusDetails];
  return gateResult("review", outcome.ok, reviewSummary(outcome.agent, kind), details, [outcome.evidence]);
}

export async function runReview(target: ReviewTarget, agent: AgentInvocation): Promise<ReviewOutcome> {
  return (await classifiedReview(target, agent)).outcome;
}

async function classifiedReview(
  target: ReviewTarget,
  agent: AgentInvocation,
): Promise<{ kind: ReviewSummaryKind; outcome: ReviewOutcome }> {
  const { config, root, task } = target;
  const base = requireBase(task);
  await requireTrustedConfig({ config, root }, `start the agent "${agent.name}"`);
  requireCopyOutside(root);
  const before = await treeHash(root, []);
  const watched = await watchedTree(root);
  const snapshot = await snapshotCommit(root, before, base, task.contract.id);
  const changedFiles = splitNul(
    (await runGit(root, ["diff", "--name-only", "-z", ...DIFF_OPTIONS, base, snapshot, "--", ".", ...OUTSIDE_REVIEW]))
      .stdout,
  );
  const found =
    target.argus === undefined
      ? null
      : await collectArgusEvidence({ ...target.argus, base, changedFiles, config, root });
  if (found !== null) await requireUnchangedTree(root, watched);
  const diff = (await runGit(root, ["diff", ...DIFF_OPTIONS, base, snapshot, "--", ".", ...OUTSIDE_REVIEW])).stdout;
  const { argus: section, prompt } = reviewPrompt({
    ...(found === null || target.argus === undefined
      ? {}
      : { argus: { candidates: found.candidates, maxBytes: target.argus.argus.maxBytes } }),
    base,
    changedFiles,
    contract: task.contract,
    contractPath: contractFile(task.contract.id),
    contractText: target.contractText,
    answers: peopleAnswers(task.record.history),
    diff,
    stage: target.stage,
  });
  const limit = reviewLimit(config, agent);
  const settings = await copySettings(root);
  const git = copyGit(settings);
  const started = performance.now();
  const reviewed = await withBaseWorktree(
    root,
    snapshot,
    async (directory) => {
      await withholdAgentConfig(git, directory, base, snapshot);
      const prepared = await treeHash(directory, [], git);
      const ran = await withIsolatedRepository(git, settings, directory, snapshot, () =>
        runAgentProcess(agent, prompt, {
          cwd: directory,
          environment: reviewEnvironment(agent),
          stdout: "capture",
          timeoutSeconds: limit.seconds,
          trust: { config, root },
          ...(target.ledger === undefined || target.ledger === null
            ? {}
            : {
                recorder: reviewRecorder(target.ledger, {
                  agent: agent.name,
                  attempts: task.record.attempts,
                  command: agentArgv(agent, PROMPT_PLACEHOLDER),
                  cwd: directory,
                  model: agent.model,
                  stage: target.stage,
                }),
              }),
        }),
      );
      return { copyChanged: (await treeHash(directory, [], git)) !== prepared, ran };
    },
    settingArguments(settings),
  );
  const durationMs = Math.round(performance.now() - started);
  const treeChanged = (await watchedTree(root)) !== watched;
  const { ran } = reviewed;
  const offered =
    section === null || found === null ? new Map<string, string>() : offeredIds(found.candidates, section.included);
  const parsed = parseVerdict(ran.stdout, offered.size === 0 ? [] : [ANSWERS_KEY]);
  const blocking = parsed.verdict === null ? [] : blockingFindings(parsed.verdict);
  const runProblems = [
    ...(ran.timedOut
      ? [`the review agent did not finish within ${limit.seconds} seconds`, reviewLimitDetail(limit)]
      : []),
    ...(!ran.timedOut && ran.exitCode !== 0 ? [`the review agent exited with ${ran.exitCode}`] : []),
    ...(ran.overflowed ? ["the review agent printed more than 1 MiB"] : []),
    ...(reviewed.copyChanged ? ["the review agent changed files in its copy of the repository"] : []),
    ...(treeChanged ? ["the working tree changed while the review ran"] : []),
  ];
  const problems = [
    ...runProblems,
    ...(parsed.problem === null ? [] : [parsed.problem]),
    ...(parsed.verdict?.verdict === "pass" && blocking.length > 0
      ? [`the verdict is pass, but ${blocking.length} finding(s) are critical or major`]
      : []),
  ];
  const ok = problems.length === 0 && parsed.verdict?.verdict === "pass";
  const evidence: CheckEvidence = {
    command: agentArgv(agent, PROMPT_PLACEHOLDER).join(" "),
    durationMs,
    exitCode: ran.timedOut ? null : ran.exitCode,
    expect: "pass",
    name: `${REVIEW_CHECK_PREFIX}${agent.name}`,
    ok,
    outputSha256: sha256Hex(ran.stdout),
    outputTail: textTail(ran.stdout),
    timedOut: ran.timedOut,
  };
  const sending =
    found === null || target.argus === undefined
      ? null
      : await sendVerdicts({
          before: watched,
          clean: parsed.verdict !== null && runProblems.length === 0,
          found,
          input: { argus: target.argus.argus, base, config, root },
          model: agent.model,
          offered,
          written: parsed.extras[ANSWERS_KEY],
        });
  const verdict = parsed.verdict?.verdict ?? null;
  const kind = reviewKind(runProblems.length === 0, verdict, ok);
  const outcome = {
    agent: agent.name,
    ...(found === null ? {} : { argus: summarise(found, section, sending ?? undefined) }),
    durationMs,
    evidence,
    exitCode: ran.exitCode,
    findings: parsed.verdict?.findings ?? [],
    model: agent.model,
    ok,
    problems,
    question: parsed.verdict?.question ?? null,
    timedOut: ran.timedOut,
    verdict,
  };
  return { kind, outcome };
}

function reviewKind(clean: boolean, verdict: VerdictName | null, ok: boolean): ReviewSummaryKind {
  if (!clean || verdict === null) return "unavailable";
  if (verdict === "escalate") return "escalated";
  return ok ? "passed" : "failed";
}

async function snapshotCommit(root: string, tree: string, base: string, id: string): Promise<string> {
  const message = `ari review snapshot of ${id}`;
  const created = await runGit(root, ["commit-tree", "--no-gpg-sign", tree, "-p", base, "-m", message], {
    env: SNAPSHOT_IDENTITY,
  });
  return created.stdout.trim();
}

function reviewEnvironment(agent: AgentInvocation): PathEnvironment {
  return withAbsolutePath({ ...agentEnvironment(agent.config), [CHECK_VARIABLE]: UPDATE_CHECK_OFF });
}

function requireBase(task: Task): string {
  if (task.record.base !== null) return task.record.base;
  throw new Exit(
    `Task "${task.contract.id}" has not started, so it has no change to review`,
    `Run '${startCommand(task.contract.id)}' first`,
    FAILURE_EXIT_CODE,
    { tag: "TaskNotStarted" },
  );
}
