import { CODE_ALPHABET, CODE_LENGTH } from "../approvals/digest";
import { agentsMayOpenDialog } from "../presence/agents";

const CODE = `[${CODE_ALPHABET}]{${CODE_LENGTH}}`;
const DIALOG_LINE = new RegExp(`^ari approve(?: --accept ${CODE}(?:,${CODE})*)?(?: --json)?$`);
const PEOPLE_DECIDE =
  "'ari approve' records a person's decision: a stage approval, an answer, an accepted contract or trust in the configured commands; file an answer or a contract reason with 'ari propose' and tell the person the one command that it prints, and pass text that contains these words in a file, as in 'git commit -F <file>'";
const DIALOG_FORMS =
  "this person lets agents start exactly 'ari approve' and 'ari approve --accept <code>[,<code>...]', alone on the command line, with --json at most";

export function approveReason(): string {
  return agentsMayOpenDialog() ? `${PEOPLE_DECIDE}; ${DIALOG_FORMS}` : PEOPLE_DECIDE;
}

export function opensDialogOnly(command: string): boolean {
  return DIALOG_LINE.test(command.trim()) && agentsMayOpenDialog();
}
