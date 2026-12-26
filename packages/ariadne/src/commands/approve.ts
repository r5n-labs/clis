import { args, Exit, FAILURE_EXIT_CODE, type Output, positionals, UsageError } from "@r5n/cli-core";
import { defineCommand } from "../define-command";
import { decisionSigner } from "../services/decisions/recording";
import { gitUserName } from "../services/repo";
import { snapshotAutomatically } from "../services/snapshots/save";
import { trustKey } from "../services/trust/record";
import { amendTask, approveStage, resolveTask } from "../services/workflow";
import { holderOf } from "../services/worktrees";
import { confirmRevoke, confirmTaskDecision, type DecisionPlace } from "./approve-confirm";
import { listInbox } from "./approve-inbox";
import { recordedText } from "./approve-screen";
import { projectRoot, requireOutsideRun } from "./shared";
import { renderRevoke, revokeTrust, showOrGrantTrust } from "./trust-mode";

type ApproveMode = "inbox" | "stage" | "answer" | "contract" | "config";
type ApproveFlags = {
  answer?: string;
  config: boolean;
  contract: boolean;
  onto?: string;
  reason?: string;
  revoke: boolean;
  yes: boolean;
};

const STAGE_FORM = "ari approve <id>";
const ANSWER_FORM = "ari approve <id> --answer <text>";
const CONTRACT_FORM = "ari approve <id> --contract --reason <text> [--onto <ref>]";
const CONFIG_FORM = "ari approve --config [--yes | --revoke]";
const STAYS_DONE = "The task stays done, and 'ari verify --base <ref>' re-runs its accepted checks and invariants";

export const approve = defineCommand({
  args: args({
    answer: { description: "Answer a blocked task's question, record it as a decision and resume it", type: "string" },
    config: {
      default: false,
      description: "Show the commands that .ari makes ari run, and trust them with --yes or revoke with --revoke",
      type: "boolean",
    },
    contract: {
      default: false,
      description:
        "Accept a changed contract: re-freeze its hashes and withdraw the stage's approvals (a done task: its checks, invariants and criteria only)",
      type: "boolean",
    },
    onto: { description: "With --contract: move the base to the merge base of HEAD and this ref", type: "string" },
    reason: { description: "With --contract: why the contract or locked files changed", type: "string" },
    revoke: {
      default: false,
      description: "With --config: forget the trust record of this repository",
      type: "boolean",
    },
    yes: {
      alias: "y",
      default: false,
      description: "With --config: trust the commands without asking",
      type: "boolean",
    },
  }),
  description:
    "List the decisions that wait for a person, or record one: approve a stage, answer a blocked task, accept a contract, trust commands",
  examples: [
    "ari approve",
    "ari approve add-profile-inheritance",
    'ari approve add-profile-inheritance --answer "No; secrets stay per profile"',
    'ari approve add-profile-inheritance --contract --reason "Widen scope to the loader"',
    "ari approve --config",
    "ari approve --config --yes",
    "ari approve --config --revoke --json",
  ],
  json: true,
  name: "approve",
  positionals: positionals({
    id: { description: "Task id (not with --config); without one and without a mode, list what waits for a person" },
  }),
  run: async (ctx) => {
    requireOutsideRun("ari approve");
    const flags: ApproveFlags = ctx.args;
    const { id } = ctx.positionals;
    const mode = approveMode(flags, id);
    const here = await projectRoot();
    if (mode === "inbox") {
      await listInbox(ctx.output, here);
      return undefined;
    }
    const target = id ?? "";
    const root = mode === "config" ? here : await holderOf(here, target);
    const place: DecisionPlace = { here, root };
    switch (mode) {
      case "config": {
        if (flags.revoke) {
          await confirmRevoke(trustKey(root));
          ctx.output.result(revokeTrust(root), renderRevoke);
          return undefined;
        }
        const shown = await showOrGrantTrust(root, { json: ctx.json, yes: flags.yes });
        ctx.output.result(shown.report, shown.render);
        return shown.failed ? FAILURE_EXIT_CODE : undefined;
      }
      case "answer": {
        const answer = flags.answer ?? "";
        const decision = { answer, id: target, kind: "answer" as const };
        const signer = await confirmTaskDecision(place, decision, () => decisionSigner(root, target));
        const resolved = await resolveTask(root, target, answer, { signer });
        const { contract, record } = resolved.task;
        const result = { id: contract.id, knowledgeId: resolved.knowledgeId, status: record.status };
        ctx.output.result(result, ({ knowledgeId }) =>
          recordedText("Answer recorded; the task is active again", [
            knowledgeId === null
              ? "Not a decision: the answer to the run's own question is a task note"
              : `Saved as the decision ${knowledgeId}`,
          ]),
        );
        return undefined;
      }
      case "contract": {
        const reason = flags.reason ?? "";
        const decision = { id: target, kind: "contract" as const, onto: flags.onto, reason };
        const signer = await confirmTaskDecision(place, decision, () => decisionSigner(root, target));
        const amended = await amendTask(root, target, reason, { onto: flags.onto, signer });
        const result = { base: amended.record.base, id: amended.contract.id, reason, status: amended.record.status };
        ctx.output.result(result, ({ status }) =>
          recordedText("Contract accepted", status === "done" ? [STAYS_DONE] : []),
        );
        return undefined;
      }
      case "stage":
        await approveCurrentStage(ctx.output, place, target);
        return undefined;
    }
  },
});

async function approveCurrentStage(output: Output, place: DecisionPlace, id: string): Promise<void> {
  const { root } = place;
  const by = await gitUserName(root);
  if (by === null) {
    throw new Exit(
      `git user.name is not set in ${root}, so the approval cannot say who gave it`,
      "Run 'git config --global user.name \"<your name>\"', then run the command again",
      FAILURE_EXIT_CODE,
      { tag: "ApproverUnknown" },
    );
  }
  const signer = await confirmTaskDecision(place, { by, id, kind: "stage" }, () => decisionSigner(root, id));
  const task = await approveStage(root, id, by, { signer });
  const approval = task.record.approvals.at(-1);
  const saved = await snapshotAutomatically(root, task.contract.id, "approve");
  if (saved.warning !== null) process.stderr.write(`${saved.warning}\n`);
  const result = {
    by,
    id: task.contract.id,
    stage: approval?.stage ?? null,
    ...(saved.id === null ? {} : { snapshot: saved.id }),
  };
  output.result(result, ({ snapshot, stage }) =>
    recordedText(
      `Stage ${stage ?? "unknown"} approved as ${by}`,
      snapshot === undefined ? [] : [`Snapshot ${snapshot} saved`],
    ),
  );
}

function approveMode(flags: ApproveFlags, id: string | undefined): ApproveMode {
  const chosen = [
    ...(flags.answer !== undefined ? (["--answer"] as const) : []),
    ...(flags.contract ? (["--contract"] as const) : []),
    ...(flags.config ? (["--config"] as const) : []),
  ];
  if (chosen.length > 1) {
    throw new UsageError(
      `${chosen.join(" and ")} exclude each other`,
      `Pass one of them: '${ANSWER_FORM}', '${CONTRACT_FORM}' or '${CONFIG_FORM}'`,
    );
  }
  if (!flags.config && (flags.yes || flags.revoke)) {
    throw new UsageError(`${flags.yes ? "--yes" : "--revoke"} applies only with --config`, `Run '${CONFIG_FORM}'`);
  }
  if (!flags.contract && (flags.reason !== undefined || flags.onto !== undefined)) {
    throw new UsageError(
      `${flags.reason !== undefined ? "--reason" : "--onto"} applies only with --contract`,
      `Run '${CONTRACT_FORM}'`,
    );
  }
  if (flags.config) {
    if (id !== undefined) throw new UsageError("--config takes no task id", `Run '${CONFIG_FORM}'`);
    if (flags.yes && flags.revoke) throw new UsageError("--yes and --revoke conflict", `Run '${CONFIG_FORM}'`);
    return "config";
  }
  if (id === undefined && flags.answer === undefined && !flags.contract) return "inbox";
  const form = flags.answer !== undefined ? ANSWER_FORM : flags.contract ? CONTRACT_FORM : STAGE_FORM;
  if (id === undefined) throw new UsageError("ari approve needs a task id", `Run '${form}', or '${CONFIG_FORM}'`);
  if (flags.answer !== undefined) {
    if (flags.answer.trim().length === 0) throw new UsageError("--answer needs a non-empty text", `Run '${form}'`);
    return "answer";
  }
  if (!flags.contract) return "stage";
  if (flags.reason === undefined || flags.reason.trim().length === 0) {
    throw new UsageError("--contract needs --reason with a non-empty text", `Run '${form}'`);
  }
  if (flags.onto !== undefined && flags.onto.trim().length === 0) {
    throw new UsageError("--onto must not be empty", `Leave --onto out, or run '${form}'`);
  }
  return "contract";
}
