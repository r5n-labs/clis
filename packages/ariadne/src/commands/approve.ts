import { args, Exit, FAILURE_EXIT_CODE, positionals, UsageError } from "@r5n/cli-core";
import { defineCommand } from "../define-command";
import { choiceOf } from "../services/approvals/choices";
import { CODE_SEPARATOR, readCode } from "../services/approvals/digest";
import type { PendingDecision } from "../services/approvals/displayed";
import type { RecordedTask } from "../services/approvals/record";
import { gitUserName } from "../services/repo";
import { trustKey } from "../services/trust/record";
import { holderOf } from "../services/worktrees";
import { confirmRevoke, decideOne } from "./approve-confirm";
import { acceptCodes, decideFromList } from "./approve-inbox";
import { doneText } from "./approve-render";
import { projectRoot, requireOutsideRun } from "./shared";
import { renderRevoke, revokeTrust, showOrGrantTrust } from "./trust-mode";

type TaskMode = "stage" | "answer" | "contract";
type ApproveMode = TaskMode | "inbox" | "accept" | "config";
type ApproveFlags = {
  accept?: string;
  answer?: string;
  config: boolean;
  contract: boolean;
  onto?: string;
  reason?: string;
  revoke: boolean;
  yes: boolean;
};

const STAGE_FORM = "ari approve <id>";
const ACCEPT_FORM = "ari approve --accept <code>[,<code>...]";
const ANSWER_FORM = "ari approve <id> --answer <text>";
const CONTRACT_FORM = "ari approve <id> --contract --reason <text> [--onto <ref>]";
const CONFIG_FORM = "ari approve --config [--yes | --revoke]";

export const approve = defineCommand({
  args: args({
    accept: {
      description: "Record the listed decisions with these codes, comma-separated, after one confirmation",
      type: "string",
    },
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
    "Decide what waits for a person: pick from the list, or approve a stage, answer a blocked task, accept a contract, trust commands",
  examples: [
    "ari approve",
    "ari approve --accept 7K2M9QXA",
    "ari approve --accept 7K2M9QXA,3FW8R1TB",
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
    id: {
      description:
        "Task id (not with --config or --accept); without one and without a mode, list what waits for a person, and pick from it at a terminal",
    },
  }),
  run: async (ctx) => {
    requireOutsideRun("ari approve");
    const flags: ApproveFlags = ctx.args;
    const { id } = ctx.positionals;
    const mode = approveMode(flags, id);
    const codes = flags.accept === undefined ? [] : acceptedCodes(flags.accept);
    const here = await projectRoot();
    if (mode === "inbox") return decideFromList(ctx.output, here, ctx.json);
    if (mode === "accept") return acceptCodes(ctx.output, here, codes);
    if (mode === "config") {
      if (flags.revoke) {
        await confirmRevoke(trustKey(here));
        ctx.output.result(revokeTrust(here), renderRevoke);
        return undefined;
      }
      const shown = await showOrGrantTrust(here, { json: ctx.json, yes: flags.yes });
      ctx.output.result(shown.report, shown.render);
      return shown.failed ? FAILURE_EXIT_CODE : undefined;
    }
    const root = await holderOf(here, id ?? "");
    const decision = await pendingDecision(root, mode, id ?? "", flags);
    const recorded = await decideOne(here, await choiceOf(root, decision));
    ctx.output.result(resultOf(recorded), () => doneText(recorded));
    return undefined;
  },
});

async function pendingDecision(
  root: string,
  mode: TaskMode,
  id: string,
  { answer = "", onto, reason = "" }: ApproveFlags,
): Promise<PendingDecision> {
  switch (mode) {
    case "answer":
      return { answer, id, kind: mode };
    case "contract":
      return { id, kind: mode, onto, reason };
    case "stage":
      return { by: await approver(root), id, kind: mode };
  }
}

async function approver(root: string): Promise<string> {
  const by = await gitUserName(root);
  if (by !== null) return by;
  throw new Exit(
    `git user.name is not set in ${root}, so the approval cannot say who gave it`,
    "Run 'git config --global user.name \"<your name>\"', then run the command again",
    FAILURE_EXIT_CODE,
    { tag: "ApproverUnknown" },
  );
}

function resultOf(recorded: RecordedTask): object {
  const { base, id, status } = recorded.record;
  switch (recorded.kind) {
    case "answer":
      return { id, knowledgeId: recorded.knowledgeId, status };
    case "contract":
      return { base, id, reason: recorded.reason, status };
    case "stage": {
      const { by, snapshot, stage } = recorded;
      return { by, id, stage, ...(snapshot === null ? {} : { snapshot }) };
    }
  }
}

function acceptedCodes(list: string): string[] {
  const words = list.split(CODE_SEPARATOR).map((word) => word.trim());
  if (words.every((word) => word === "")) throw new UsageError("--accept needs a code", `Run '${ACCEPT_FORM}'`);
  const codes = words.map((word) => {
    const code = readCode(word);
    if (code !== null) return code;
    throw new UsageError(`"${word}" is not a code of the list`, `Run '${ACCEPT_FORM}' with codes that the list shows`);
  });
  return [...new Set(codes)];
}

function approveMode(flags: ApproveFlags, id: string | undefined): ApproveMode {
  const chosen = [
    ...(flags.accept !== undefined ? (["--accept"] as const) : []),
    ...(flags.answer !== undefined ? (["--answer"] as const) : []),
    ...(flags.contract ? (["--contract"] as const) : []),
    ...(flags.config ? (["--config"] as const) : []),
  ];
  if (chosen.length > 1) {
    throw new UsageError(
      `${chosen.join(" and ")} exclude each other`,
      `Pass one of them: '${ACCEPT_FORM}', '${ANSWER_FORM}', '${CONTRACT_FORM}' or '${CONFIG_FORM}'`,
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
  if (flags.accept !== undefined) {
    if (id !== undefined) throw new UsageError("--accept takes codes, not a task id", `Run '${ACCEPT_FORM}'`);
    return "accept";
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
