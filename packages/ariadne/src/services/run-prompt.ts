import { fencedBlock, itemStart, itemText, NESTED_MARGIN, oneLine } from "../domain/quote";
import type { GateResult, Note } from "../domain/types";
import { buildContext } from "./context";
import { detailLine, summaryLine } from "./context-failure";
import { type StageCompletion, showTask } from "./workflow";

export type StageAttempt = Pick<StageCompletion, "attempts" | "budget" | "gates" | "outcome" | "stage"> & {
  question: string | null;
};
export type PromptLead =
  | { kind: "none" }
  | { kind: "failure"; attempt: StageAttempt }
  | { kind: "silent"; cause: string }
  | { kind: "notes"; notes: readonly Note[] }
  | { kind: "interrupted" };

export const INTERRUPTED_LINE =
  "The previous turn of this stage was interrupted before ari checked it; its changes are still in this worktree, so review them before you go on.";

const DETAIL_LINES_SHOWN = 20;
const SECTION_BREAK = "\n\n";
const NOTE_LEAD = "note";

export function unattendedBlock(id: string): string {
  return [
    "This run is unattended: no person reads this session or answers questions in it.",
    `- Work only inside the scope of task "${id}". Under .ari/, edit only the task's design, and its contract only when the stage asks for it.`,
    `- If you need a decision, or a contract change that the stage does not ask for, run 'ari task ${id} --block "<question>"', file the answer that you suggest with 'ari propose ${id} --answer "<text>"', or the reason for the change with 'ari propose ${id} --contract --reason "<text>"', put the one command that it prints into your final message for the person, and stop.`,
    "- When the stage needs a person's approval, finish its work and stop; ari tells the person.",
    "- Only people decide: never run 'ari approve', 'ari memory --restore' or 'ari uninstall'; they refuse during this run.",
    "- Do not push, merge, rebase or switch branches; ari handles the task's branch.",
    "- When the stage's work is complete, stop. Ariadne then runs 'ari done' and sends you any failures.",
  ].join("\n");
}

export async function runPrompt(root: string, id: string, lead: PromptLead): Promise<string> {
  const view = await showTask(root, id);
  const context = (await buildContext(root, { id })).text;
  const instruction = `Current stage: ${view.stage ?? "none"}. ${view.instruction ?? ""}`.trim();
  const leading = leadText(lead);
  return [context, instruction, ...(leading === null ? [] : [leading]), unattendedBlock(id)].join(SECTION_BREAK);
}

function leadText(lead: PromptLead): string | null {
  switch (lead.kind) {
    case "none":
      return null;
    case "failure":
      return failureReport(lead.attempt);
    case "interrupted":
      return INTERRUPTED_LINE;
    case "silent":
      return `The previous turn ended without a result: ${lead.cause}. Nothing was recorded.`;
    case "notes":
      return [
        "## Notes since the stage waited",
        ...lead.notes.map((note) => `-${itemText(note.text, NOTE_LEAD)}`),
      ].join("\n");
  }
}

function failureReport(failure: StageAttempt): string {
  const lines = failure.gates.filter((gate) => !gate.ok).flatMap((gate) => gateLines(gate));
  return [`'ari done' failed (attempt ${failure.attempts} of ${failure.budget}):`, ...lines].join("\n");
}

function gateLines(gate: GateResult): string[] {
  const details = gate.details.slice(0, DETAIL_LINES_SHOWN).map(detailLine);
  const tails = gate.checks
    .filter((check) => !check.ok && check.outputTail.length > 0)
    .map((check) => `  - ${itemStart(oneLine(check.name))} output:${fencedBlock(check.outputTail, NESTED_MARGIN)}`);
  return [summaryLine(gate), ...details, ...tails];
}
