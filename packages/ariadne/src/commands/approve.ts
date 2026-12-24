import { args, Exit, FAILURE_EXIT_CODE, type Output, positionals, UsageError } from "@r5n/cli-core";
import { defineCommand } from "../define-command";
import { decisionSigner } from "../services/decisions/recording";
import { gitUserName } from "../services/repo";
import { snapshotAutomatically } from "../services/snapshots/save";
import { trustKey } from "../services/trust/record";
import { amendTask, approveStage, resolveTask } from "../services/workflow";
import { requireHeldHere } from "../services/worktrees";
import {
  confirmRevoke,
  confirmTaskDecision,
  REVOKE_WORD,
  requireDecisionTerminal,
  TASK_ID_WORD,
} from "./approve-confirm";
import { projectRoot, requireOutsideRun } from "./shared";
import { renderRevoke, revokeTrust, showOrGrantTrust } from "./trust-mode";

type ApproveMode = "stage" | "answer" | "contract" | "config";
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
const REVOKE_FORM = "ari approve --config --revoke";
const DECISION_FORMS: Record<ApproveMode, string> = {
  answer: ANSWER_FORM,
  config: REVOKE_FORM,
  contract: CONTRACT_FORM,
  stage: STAGE_FORM,
};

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
  description: "Record a person's decision: approve a stage, answer a blocked task, accept a contract, trust commands",
  examples: [
    "ari approve add-profile-inheritance",
    'ari approve add-profile-inheritance --answer "No; secrets stay per profile"',
    'ari approve add-profile-inheritance --contract --reason "Widen scope to the loader"',
    "ari approve --config",
    "ari approve --config --yes",
    "ari approve --config --revoke --json",
  ],
  json: true,
  name: "approve",
  positionals: positionals({ id: { description: "Task id (not with --config)" } }),
  run: async (ctx) => {
    requireOutsideRun("ari approve");
    const flags: ApproveFlags = ctx.args;
    const { id } = ctx.positionals;
    const mode = approveMode(flags, id);
    requireTerminalFor(mode, flags);
    const root = await projectRoot();
    const target = id ?? "";
    if (mode !== "config") await requireHeldHere(root, target);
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
        const signer = await confirmTaskDecision(root, decision, () => decisionSigner(root, target));
        const resolved = await resolveTask(root, target, answer, { signer });
        const { contract, record } = resolved.task;
        const result = { id: contract.id, knowledgeId: resolved.knowledgeId, status: record.status };
        ctx.output.result(result, ({ id: answered, knowledgeId }) =>
          knowledgeId === null
            ? `Task "${answered}" is active again; the answer to the run's own question is a task note`
            : `Task "${answered}" is active again; decision ${knowledgeId} recorded`,
        );
        return undefined;
      }
      case "contract": {
        const reason = flags.reason ?? "";
        const decision = { id: target, kind: "contract" as const, onto: flags.onto, reason };
        const signer = await confirmTaskDecision(root, decision, () => decisionSigner(root, target));
        const amended = await amendTask(root, target, reason, { onto: flags.onto, signer });
        const result = { base: amended.record.base, id: amended.contract.id, reason, status: amended.record.status };
        ctx.output.result(result, ({ id: accepted, status }) =>
          status === "done"
            ? `Accepted the changed contract of "${accepted}"; it stays done, and 'ari verify --base <ref>' re-runs its accepted checks and invariants`
            : `Accepted the changed contract of "${accepted}"`,
        );
        return undefined;
      }
      case "stage":
        await approveCurrentStage(ctx.output, root, target);
        return undefined;
    }
  },
});

function requireTerminalFor(mode: ApproveMode, flags: ApproveFlags): void {
  if (mode === "config" && !flags.revoke) return;
  requireDecisionTerminal(DECISION_FORMS[mode], mode === "config" ? REVOKE_WORD : TASK_ID_WORD);
}

async function approveCurrentStage(output: Output, root: string, id: string): Promise<void> {
  const by = await gitUserName(root);
  if (by === null) throw new Exit("git user.name is not set", "Run 'git config user.name \"<your name>\"'");
  const signer = await confirmTaskDecision(root, { by, id, kind: "stage" }, () => decisionSigner(root, id));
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
  output.result(result, ({ id: approved, snapshot, stage }) => {
    const line = `Approved stage ${stage ?? "unknown"} of "${approved}" as ${by}`;
    return snapshot === undefined ? line : `${line}\nSnapshot ${snapshot} saved`;
  });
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
