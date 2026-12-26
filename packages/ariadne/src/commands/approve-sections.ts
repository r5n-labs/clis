import type { Choice, TaskChoice, TrustChoice } from "../services/approvals/choices";
import type { PendingDecision } from "../services/approvals/displayed";
import { commandLines, trustLine } from "../services/approvals/inbox";
import type { ProposalAuthor } from "../services/approvals/proposal-schema";
import type { DecisionSigner } from "../services/decisions/recording";
import { agentsMayStart } from "../services/presence/agents";
import type { DecisionScreen, ScreenRow, ScreenSection } from "./approve-screen";

export type ShownChoice = { choice: Choice; signer: DecisionSigner | null };

const AUTHORS: Record<ProposalAuthor, string> = { agent: "an agent", run: "an agent of ari run" };
const TYPED_HERE = "whoever typed it into this command";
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
  const { decision, stage, state } = choice;
  const { contract, record } = state.stored.task;
  const writer = writerOf(choice);
  const further: ScreenRow[] = [
    ...(writer === null ? [] : [{ label: "Written by", text: writer }]),
    ...(state.root === here ? [] : [{ label: "Worktree", text: state.root }]),
    ...(signer === null ? [] : [{ label: "Signature", text: signer.summary }]),
  ];
  return {
    heading: headingOf(decision, stage),
    rows: [...decisionRows(decision, record.question), ...further],
    task: { id: decision.id, title: contract.title },
  };
}

function writerOf({ author, decision }: TaskChoice): string | null {
  if (author !== null) return AUTHORS[author];
  return decision.kind !== "stage" && agentsMayStart() ? TYPED_HERE : null;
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

function onOneLine(text: string): string {
  return text.replaceAll(LINE_BREAK, SHOWN_LINE_BREAK);
}
