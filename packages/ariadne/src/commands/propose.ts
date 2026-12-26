import { args, Exit, FAILURE_EXIT_CODE, positionals, UsageError } from "@r5n/cli-core";
import { defineCommand } from "../define-command";
import { blockedByRun } from "../domain/record";
import { utf8ByteLength } from "../domain/tokens";
import { escapeHidden } from "../domain/visible-text";
import { commandFor } from "../services/approvals/digest";
import { findHolding } from "../services/approvals/inbox";
import { type HeldTask, type ProposedText, proposalRefusal, taskCandidates } from "../services/approvals/items";
import {
  PROPOSAL_VERSION,
  type Proposal,
  type ProposalBasis,
  type ProposalKind,
  proposalBasis,
} from "../services/approvals/proposal-schema";
import {
  PROPOSAL_MAX_BYTES,
  serialiseProposal,
  withdrawProposals,
  writeProposal,
} from "../services/approvals/proposals";
import { agentsMayOpenDialog } from "../services/presence/agents";
import { requireCommittable } from "../services/privacy-guard";
import { resolveCommit } from "../services/repo";
import { insideRun } from "../services/run-marker";
import { requireTaskId } from "../services/store";
import { projectRoot } from "./shared";

type ProposeMode = "answer" | "contract" | "withdraw";
type ProposeFlags = { answer?: string; contract: boolean; onto?: string; reason?: string; withdraw: boolean };
type Proposed = {
  task: string;
  kind: ProposalKind;
  worktree: string;
  code: string | null;
  command: string | null;
  agentsMayStart: boolean;
};
type Withdrawn = { task: string; withdrawn: ProposalKind[] };

export const MAX_REASON_BYTES = 4096;

const MAY_START =
  "On this machine an agent may start it: show the person the decision, run exactly this command and wait for their touch";

const ANSWER_FORM = "ari propose <id> --answer <text>";
const CONTRACT_FORM = "ari propose <id> --contract --reason <text> [--onto <ref>]";
const WITHDRAW_FORM = "ari propose <id> --withdraw";
const FORMS = `'${ANSWER_FORM}', '${CONTRACT_FORM}' or '${WITHDRAW_FORM}'`;
const ASK_FOR = "Ask a person to look at it and confirm it with:";
const KIND_TEXT: Record<ProposalKind, string> = { answer: "an answer", contract: "a contract change" };
const TEXT_WHERE: Record<ProposalKind, string> = { answer: "The answer", contract: "The reason" };

export const propose = defineCommand({
  args: args({
    answer: { description: "Propose this answer to a blocked task's question", type: "string" },
    contract: {
      default: false,
      description: "Propose accepting the task's changed contract, or moving its base with --onto",
      type: "boolean",
    },
    onto: {
      description: "With --contract: propose moving the base to the merge base of HEAD and this ref",
      type: "string",
    },
    reason: { description: "With --contract: why the contract or its base should change", type: "string" },
    withdraw: { default: false, description: "Remove every proposal of the task", type: "boolean" },
  }),
  description: "Propose an answer or a contract change that a person may accept; a proposal records nothing",
  examples: [
    'ari propose add-profile-inheritance --answer "No; secrets stay per profile"',
    'ari propose add-profile-inheritance --contract --reason "The loader needs a second file"',
    'ari propose add-profile-inheritance --contract --reason "Rebased onto main" --onto main',
    "ari propose add-profile-inheritance --withdraw",
  ],
  json: true,
  name: "propose",
  positionals: positionals({ id: { description: "Task id" } }),
  run: async (ctx) => {
    const flags: ProposeFlags = ctx.args;
    const { id } = ctx.positionals;
    const mode = proposeMode(flags, id);
    const task = requireTaskId(id ?? "");
    const root = await projectRoot();
    if (mode === "withdraw") {
      const withdrawn = await withdrawProposals(root, task);
      ctx.output.result({ task, withdrawn } satisfies Withdrawn, renderWithdrawn);
      return undefined;
    }
    const proposed: ProposedText =
      mode === "contract" && flags.onto !== undefined
        ? { onto: flags.onto, text: flags.reason ?? "" }
        : { text: (mode === "answer" ? flags.answer : flags.reason) ?? "" };
    const held = await requireHolding(root, task);
    await requireProposable(held, mode, proposed);
    const proposal = proposalOf(held, mode, proposed, proposalBasis(held.stored.task.record));
    requireStorable(proposal);
    await writeProposal(root, proposal);
    const code = await codeOf(root, task, mode);
    const command = code === null ? null : commandFor([code]);
    const result: Proposed = {
      agentsMayStart: agentsMayOpenDialog(),
      code,
      command,
      kind: mode,
      task,
      worktree: held.root,
    };
    ctx.output.result(result, renderProposed);
    return undefined;
  },
  tier: "primary",
});

function proposeMode(flags: ProposeFlags, id: string | undefined): ProposeMode {
  const chosen = [
    ...(flags.answer !== undefined ? (["--answer"] as const) : []),
    ...(flags.contract ? (["--contract"] as const) : []),
    ...(flags.withdraw ? (["--withdraw"] as const) : []),
  ];
  if (chosen.length > 1)
    throw new UsageError(`${chosen.join(" and ")} exclude each other`, `Pass one of them: ${FORMS}`);
  if (!flags.contract && (flags.reason !== undefined || flags.onto !== undefined)) {
    const flag = flags.reason !== undefined ? "--reason" : "--onto";
    throw new UsageError(`${flag} applies only with --contract`, `Run '${CONTRACT_FORM}'`);
  }
  const mode = chosen[0];
  if (mode === undefined) throw new UsageError("ari propose needs a mode", `Run ${FORMS}`);
  if (id === undefined) throw new UsageError("ari propose needs a task id", `Run ${FORMS}`);
  if (mode === "--withdraw") return "withdraw";
  if (mode === "--answer") {
    if ((flags.answer ?? "").trim().length === 0) {
      throw new UsageError("--answer needs a non-empty text", `Run '${ANSWER_FORM}'`);
    }
    return "answer";
  }
  if ((flags.reason ?? "").trim().length === 0) {
    throw new UsageError("--contract needs --reason with a non-empty text", `Run '${CONTRACT_FORM}'`);
  }
  if (flags.onto !== undefined && flags.onto.trim().length === 0) {
    throw new UsageError("--onto must not be empty", `Leave --onto out, or run '${CONTRACT_FORM}'`);
  }
  return "contract";
}

async function requireHolding(root: string, id: string): Promise<HeldTask> {
  const { held, warnings } = await findHolding(root, id);
  if (held !== null) return held;
  for (const warning of warnings) process.stderr.write(`${escapeHidden(warning)}\n`);
  if (warnings.length === 0) {
    throw new Exit(`Task "${id}" does not exist in any worktree`, "Run 'ari task' to see the tasks of this repository");
  }
  throw new Exit(
    `Task "${id}" was not found in any worktree that ari could read`,
    "The warnings above name what could not be read; fix it and propose again",
  );
}

function requireStorable(proposal: Proposal): void {
  const size = utf8ByteLength(serialiseProposal(proposal));
  if (size <= PROPOSAL_MAX_BYTES) return;
  throw new Exit(
    `The proposal file would be ${size} bytes, but the inbox reads at most ${PROPOSAL_MAX_BYTES}`,
    `Shorten the ${proposal.kind === "answer" ? "answer" : "reason"}`,
    FAILURE_EXIT_CODE,
    { tag: "ProposalTooLong" },
  );
}

async function requireProposable(held: HeldTask, kind: ProposalKind, proposed: ProposedText): Promise<void> {
  const { config, root, stored } = held;
  const { record } = stored.task;
  const refusal = await proposalRefusal(held, kind, proposed);
  if (refusal !== null) {
    throw new Exit(refusal, `Look at the task with 'ari task ${record.id}'`, FAILURE_EXIT_CODE, {
      tag: "ProposalNotApplicable",
    });
  }
  const limit = kind === "contract" ? MAX_REASON_BYTES : config.knowledge.maxEntryBytes;
  const size = utf8ByteLength(proposed.text.trim());
  if ((kind === "contract" || !blockedByRun(record)) && size > limit) {
    throw new Exit(
      `${TEXT_WHERE[kind]} is ${size} bytes, but a proposal holds at most ${limit}`,
      kind === "contract"
        ? "Shorten the reason"
        : "Shorten the answer, or raise knowledge.maxEntryBytes in .ari/config.json",
      FAILURE_EXIT_CODE,
      { tag: "ProposalTooLong" },
    );
  }
  await requireCommittable(root, [{ text: proposed.text.trim(), where: TEXT_WHERE[kind] }], record.base ?? undefined);
  if (proposed.onto !== undefined) await resolveCommit(root, proposed.onto);
}

function proposalOf(held: HeldTask, kind: ProposalKind, proposed: ProposedText, basis: ProposalBasis): Proposal {
  const common: Omit<Proposal, "kind"> = {
    author: insideRun() ? "run" : "agent",
    basis,
    proposedAt: new Date().toISOString(),
    task: held.stored.task.contract.id,
    v: PROPOSAL_VERSION,
    worktree: held.root,
  };
  const text = proposed.text.trim();
  if (kind === "answer") return { ...common, answer: text, kind };
  return { ...common, kind, reason: text, ...(proposed.onto === undefined ? {} : { onto: proposed.onto }) };
}

async function codeOf(root: string, id: string, kind: ProposalKind): Promise<string | null> {
  const { held } = await findHolding(root, id);
  if (held === null) return null;
  const candidates = await taskCandidates(held);
  return candidates.find(({ item }) => item.kind === kind && item.source === "proposal")?.item.code ?? null;
}

function renderProposed({ agentsMayStart, command, kind, task }: Proposed): string {
  const filed = `Proposed ${KIND_TEXT[kind]} for "${task}", which records nothing`;
  if (command === null) return filed;
  return [`${filed}. ${ASK_FOR}`, `  ${command}`, ...(agentsMayStart ? [MAY_START] : [])].join("\n");
}

function renderWithdrawn({ task, withdrawn }: Withdrawn): string {
  if (withdrawn.length === 0) return `No proposal of "${task}" was waiting`;
  return `Withdrew the ${withdrawn.join(" and ")} proposal${withdrawn.length === 1 ? "" : "s"} of "${task}"`;
}
