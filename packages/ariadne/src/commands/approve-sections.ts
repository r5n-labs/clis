import type { Choice, TaskChoice, TrustChoice } from "../services/approvals/choices";
import type { PendingDecision } from "../services/approvals/displayed";
import { commandLines, trustLine } from "../services/approvals/inbox";
import type { ProposalAuthor } from "../services/approvals/proposal-schema";
import type { DecisionSigner } from "../services/decisions/recording";
import type { DecisionScreen, ScreenRow, ScreenSection } from "./approve-screen";

export type ShownChoice = { choice: Choice; signer: DecisionSigner | null };

const AUTHORS: Record<ProposalAuthor, string> = { agent: "an agent", run: "an agent of ari run" };
const TRUST_HEADING = "Trust the configured commands";
const TRUST_QUESTION = "Trust these commands?";
const LINE_BREAK = "\n";
const SHOWN_LINE_BREAK = "\\n";

export function decisionScreen(here: string, shown: readonly ShownChoice[]): DecisionScreen {
  const [first] = shown;
  const question =
    first !== undefined && shown.length === 1 ? questionOf(first.choice) : `Record these ${shown.length} decisions?`;
  return { question, sections: shown.map(({ choice, signer }) => sectionOf(here, choice, signer)) };
}

export function revokeScreen(root: string): DecisionScreen {
  return {
    question: "Forget this trust record?",
    sections: [{ heading: "Forget a trust record", rows: [{ label: "Repository", text: root }], task: null }],
  };
}

export function confirmationReason(choices: readonly Choice[]): string {
  const [first] = choices;
  if (first !== undefined && choices.length === 1) return reasonOf(first);
  return `record ${choices.length} ari decisions: ${choices.map(shortReason).join(", ")}`;
}

export function subjectOf(choice: Choice): string {
  if (choice.subject === "trust") return "the configured commands";
  const { id, kind } = choice.decision;
  switch (kind) {
    case "stage":
      return `the ${choice.stage ?? ""} stage of ${id}`;
    case "answer":
      return `the answer to ${id}`;
    case "contract":
      return `the contract of ${id}`;
  }
}

function sectionOf(here: string, choice: Choice, signer: DecisionSigner | null): ScreenSection {
  return choice.subject === "trust" ? trustSection(choice) : taskSection(here, choice, signer);
}

function trustSection({ status, worktrees }: TrustChoice): ScreenSection {
  const commands = status.commands.flatMap(commandLines).map((line) => line.trim());
  return {
    heading: TRUST_HEADING,
    rows: [
      { label: "State", text: trustLine(status) },
      { label: "Commands", text: commands.map(onOneLine).join(LINE_BREAK) },
      { label: "Used in", text: worktrees.map(onOneLine).join(LINE_BREAK) },
    ],
    task: null,
  };
}

function taskSection(here: string, choice: TaskChoice, signer: DecisionSigner | null): ScreenSection {
  const { author, decision, stage, state } = choice;
  const { contract, record } = state.stored.task;
  const further: ScreenRow[] = [
    ...(author === null ? [] : [{ label: "Written by", text: AUTHORS[author] }]),
    ...(state.root === here ? [] : [{ label: "Worktree", text: state.root }]),
    ...(signer === null ? [] : [{ label: "Signature", text: signer.summary }]),
  ];
  return {
    heading: headingOf(decision, stage),
    rows: [...decisionRows(decision, record.question), ...further],
    task: { id: decision.id, title: contract.title },
  };
}

function headingOf({ kind }: PendingDecision, stage: string | null): string {
  switch (kind) {
    case "stage":
      return `Approve the ${stage ?? ""} stage`;
    case "answer":
      return "Answer a blocked task";
    case "contract":
      return "Accept a changed contract";
  }
}

function questionOf(choice: Choice): string {
  if (choice.subject === "trust") return TRUST_QUESTION;
  switch (choice.decision.kind) {
    case "stage":
      return "Approve this stage?";
    case "answer":
      return "Record this answer?";
    case "contract":
      return "Accept this contract?";
  }
}

function decisionRows(decision: PendingDecision, question: string | null): ScreenRow[] {
  switch (decision.kind) {
    case "stage":
      return [{ label: "Approver", text: decision.by }];
    case "answer":
      return [
        { label: "Question", text: question ?? "" },
        { label: "Answer", text: decision.answer },
      ];
    case "contract":
      return [
        { label: "Reason", text: decision.reason },
        ...(decision.onto === undefined
          ? []
          : [{ label: "Base", text: `moves to the merge base of HEAD and ${decision.onto}` }]),
      ];
  }
}

function reasonOf(choice: Choice): string {
  if (choice.subject === "trust") return `trust the commands that ari would run in ${choice.status.root}`;
  const { id, kind } = choice.decision;
  switch (kind) {
    case "stage":
      return `approve the ${choice.stage ?? ""} stage of ari task "${id}"`;
    case "answer":
      return `answer the question of ari task "${id}"`;
    case "contract":
      return `accept the changed contract of ari task "${id}"`;
  }
}

function shortReason(choice: Choice): string {
  return choice.subject === "trust"
    ? "trust commands"
    : `${choice.stage ?? choice.decision.kind} "${choice.decision.id}"`;
}

function onOneLine(text: string): string {
  return text.replaceAll(LINE_BREAK, SHOWN_LINE_BREAK);
}
