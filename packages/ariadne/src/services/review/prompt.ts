import type { Contract } from "../../domain/types";
import { REVIEW_SEVERITIES } from "./verdict";

export type ReviewPromptInput = {
  contract: Contract;
  contractText: string;
  contractPath: string;
  stage: string;
  base: string;
  changedFiles: readonly string[];
  diff: string;
};

const MAX_PROMPT_BYTES = 120_000;
const SHORT_COMMIT = 12;
const SECTION_BREAK = "\n\n";
const FENCE = "```";
const EXAMPLE = '{"verdict":"fail","findings":[{"severity":"major","file":"src/a.ts","line":12,"summary":"…"}]}';

export function reviewPrompt(input: ReviewPromptInput): string {
  const { contract, stage } = input;
  const head = [
    [
      `You review a change for the Ariadne task "${contract.id}" (${contract.title}), at stage ${stage}.`,
      "You run in a temporary copy of the repository. Read any file you need, but change nothing: a changed file fails the review.",
      "Judge the change against the task's contract: does it meet every acceptance criterion, stay inside the scope, and avoid bugs, regressions and risky code?",
    ].join("\n"),
    [
      "Answer with exactly one JSON object and nothing else, for example:",
      EXAMPLE,
      '- "verdict" is "pass" when the change meets the contract and has no critical or major problem, otherwise "fail".',
      `- "severity" is one of ${REVIEW_SEVERITIES.join(", ")}; "file" and "line" may be null; "findings" may be empty.`,
    ].join("\n"),
    `## Contract (${input.contractPath})\n\n${input.contractText.trim()}`,
    [
      `## Files changed since ${input.base.slice(0, SHORT_COMMIT)}`,
      "",
      ...(input.changedFiles.length === 0 ? ["(none)"] : input.changedFiles.map((file) => `- ${file}`)),
    ].join("\n"),
  ].join(SECTION_BREAK);
  const room = MAX_PROMPT_BYTES - Buffer.byteLength(head) - SECTION_BREAK.length * 2;
  return [head, `## Diff\n\n${FENCE}diff\n${fitted(input.diff, room)}\n${FENCE}`].join(SECTION_BREAK);
}

function fitted(diff: string, room: number): string {
  const bytes = Buffer.from(diff.trimEnd());
  if (bytes.length <= room) return bytes.toString();
  const notice = `\n[diff truncated after ${room} bytes; read the changed files in the copy]`;
  const kept = bytes.subarray(0, Math.max(0, room - Buffer.byteLength(notice))).toString();
  return `${kept.replace(/�$/, "")}${notice}`;
}
