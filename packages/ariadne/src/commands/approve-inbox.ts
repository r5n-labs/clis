import { canPrompt, FAILURE_EXIT_CODE, type Output } from "@r5n/cli-core";
import { escapeHidden } from "../domain/visible-text";
import { agentVariable } from "../services/agent-marker";
import { type Choice, candidatesWith, chosen, requireComplete, requireContracts } from "../services/approvals/choices";
import { collectInbox, type Inbox } from "../services/approvals/inbox";
import type { Candidate } from "../services/approvals/items";
import { type Decided, decideTogether } from "./approve-confirm";
import { missingText, pickCandidates } from "./approve-pick";
import { decisionReport, renderDecided, renderInbox, renderRefused } from "./approve-render";

type Exited = number | undefined;

export async function decideFromList(output: Output, here: string, json: boolean): Promise<Exited> {
  const { candidates, command } = await warnedInbox(here);
  const open = candidates.filter(({ item }) => item.acceptable);
  if (open.length === 0 || !canPrompt({ json }) || agentVariable() !== null) {
    output.result({ command, items: itemsOf(candidates) }, renderInbox);
    return undefined;
  }
  const refused = candidates.filter(({ item }) => !item.acceptable);
  if (refused.length > 0) process.stderr.write(`${renderRefused(itemsOf(refused))}\n`);
  const picked = await pickCandidates(open);
  requireContracts(picked.map((candidate) => chosen(candidate)));
  const choices: Choice[] = [];
  for (const candidate of picked) choices.push(chosen(candidate, await missingText(candidate)));
  return report(output, await decideTogether(here, choices));
}

export async function acceptCodes(output: Output, here: string, codes: readonly string[]): Promise<Exited> {
  const { candidates } = await warnedInbox(here);
  const picked = candidatesWith(candidates, codes);
  requireComplete(picked);
  return report(
    output,
    await decideTogether(
      here,
      picked.map((candidate) => chosen(candidate)),
    ),
  );
}

async function warnedInbox(here: string): Promise<Inbox> {
  const inbox = await collectInbox(here);
  for (const warning of inbox.warnings) process.stderr.write(`${escapeHidden(warning)}\n`);
  return inbox;
}

function report(output: Output, decided: readonly Decided[]): Exited {
  output.result(decisionReport(decided), () => renderDecided(decided));
  return decided.some(({ outcome }) => outcome.status !== "recorded") ? FAILURE_EXIT_CODE : undefined;
}

function itemsOf(candidates: readonly Candidate[]): Candidate["item"][] {
  return candidates.map(({ item }) => item);
}
