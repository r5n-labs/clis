import { basename } from "node:path";
import { Exit, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { escapeHidden } from "../domain/visible-text";
import type { Choice } from "../services/approvals/choices";
import { REASON_MAX_CHARS } from "../services/presence/confirm";
import { NOTHING_RECORDED } from "../services/presence/types";

type Room = { name: number; text: number };

const NAME_LIMITS = [64, 32, 20, 12] as const;
const TEXT_LIMIT = 120;
const SHORTEST_TEXT = 16;
const QUOTE = '"';
const INNER_QUOTE = "'";
const QUOTE_LIKE = /["\u00ab\u00bb\u02ba\u02dd\u02ee\u201c-\u201f\u2033\u2036\u275d\u275e\u301d-\u301f\uff02]/g;
const ELLIPSIS = "…";
const SHOWN_LINE_BREAK = "\\n";
const LINE_BREAKS = /\r?\n/g;
const FEWER_CODES = "Accept fewer codes at once";
const TRUST_ELSEWHERE =
  "A person reads the commands with 'ari approve --config' and trusts them with 'ari approve --config --yes'";
const SPACES = /[^\S\n]+/g;

export function dialogReason(choices: readonly Choice[], quoted: boolean): string {
  return quoted ? quotedReason(choices) : confirmationReason(choices);
}

export function confirmationReason(choices: readonly Choice[]): string {
  const [first] = choices;
  if (first !== undefined && choices.length === 1) return reasonOf(first);
  return `record ${choices.length} ari decisions: ${choices.map(shortReason).join(", ")}`;
}

function quotedReason(choices: readonly Choice[]): string {
  const reason = fittingReason(choices);
  if (reason === null) throw dialogTooSmall(choices);
  return reason;
}

function fittingReason(choices: readonly Choice[]): string | null {
  for (const name of NAME_LIMITS) {
    for (let text = TEXT_LIMIT; text >= SHORTEST_TEXT; text -= 1) {
      const reason = reasonWithin(choices, { name, text });
      if (reason.length <= REASON_MAX_CHARS) return reason;
    }
  }
  return null;
}

function reasonWithin(choices: readonly Choice[], room: Room): string {
  const [first] = choices;
  if (first !== undefined && choices.length === 1) return aloneWithin(first, room);
  return `record ${choices.length} ari decisions: ${choices.map((choice) => itemWithin(choice, room)).join("; ")}`;
}

function aloneWithin(choice: Choice, room: Room): string {
  if (choice.subject === "trust") return itemWithin(choice, room);
  const { decision } = choice;
  const task = quote(decision.id, room.name);
  switch (decision.kind) {
    case "stage":
      return `approve the ${choice.stage ?? ""} stage of ari task ${task}`;
    case "answer":
      return `answer the question of ari task ${task}: ${quote(decision.answer, room.text)}`;
    case "contract":
      return `accept the changed contract of ari task ${task}${ontoWithin(decision.onto, room)}: ${quote(decision.reason, room.text)}`;
  }
}

function itemWithin(choice: Choice, room: Room): string {
  if (choice.subject === "trust") {
    const { commands, root } = choice.status;
    const distinct = [...new Set(commands.map(({ command }) => command))];
    const noun = distinct.length === 1 ? "command" : "commands";
    const texts = distinct.map((command) => quote(command, room.text)).join(", ");
    return `trust ${distinct.length} ${noun} of ${quote(basename(root), room.name)}: ${texts}`;
  }
  const { decision } = choice;
  const task = quote(decision.id, room.name);
  switch (decision.kind) {
    case "stage":
      return `${choice.stage ?? decision.kind} ${task}`;
    case "answer":
      return `answer ${task}: ${quote(decision.answer, room.text)}`;
    case "contract":
      return `contract ${task}${ontoWithin(decision.onto, room)}: ${quote(decision.reason, room.text)}`;
  }
}

function ontoWithin(onto: string | undefined, room: Room): string {
  return onto === undefined ? "" : `, base onto ${quote(onto, room.text)}`;
}

function quote(text: string, limit: number): string {
  const line = text.trim().replace(SPACES, " ").replace(LINE_BREAKS, SHOWN_LINE_BREAK).replace(QUOTE_LIKE, INNER_QUOTE);
  const characters = [...escapeHidden(line)];
  const shown = characters.length <= limit ? characters.join("") : `${characters.slice(0, limit).join("")}${ELLIPSIS}`;
  return `${QUOTE}${shown}${QUOTE}`;
}

function dialogTooSmall(choices: readonly Choice[]): Exit {
  const tooLong = choices.filter((choice) => choice.subject === "trust" && fittingReason([choice]) === null);
  const left = `Leave the commands to trust out (${tooLong.map(({ code }) => code).join(", ")})`;
  const hints =
    tooLong.length === 0 ? [FEWER_CODES] : [...(choices.length > tooLong.length ? [left] : []), TRUST_ELSEWHERE];
  const subject =
    choices.length === 1 ? "every text of this decision" : `every text of these ${choices.length} decisions`;
  return new Exit(
    `The Touch ID dialog has no room to quote ${subject}, so ${NOTHING_RECORDED}`,
    hints.join(". "),
    FAILURE_EXIT_CODE,
    { tag: "ApproveDialogTooSmall" },
  );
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
