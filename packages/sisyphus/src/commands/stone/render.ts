import { color, log, note } from "@r5n/cli-core";
import { BUMP_COLORS, BUMP_ORDER, type Stone } from "../../domain";

const SEPARATOR_LENGTH = 40;

export const NO_STONES_TEXT = "No pending stones found";

export function renderStones(stones: readonly Stone[], verbose: boolean): string {
  if (stones.length === 0) return NO_STONES_TEXT;

  const header = `Found ${color.bold(String(stones.length))} pending stone${stones.length > 1 ? "s" : ""}`;
  return `${header}\n\n${stones.map((stone) => formatListedStone(stone, verbose)).join("\n\n")}`;
}

function formatListedStone(stone: Stone, verbose: boolean): string {
  const lines = [`${color.dim("-")} ${color.bold(stone.id)}`, `  ${color.dim("Message:")} ${stone.message}`];

  if (stone.tag) lines.push(`  ${color.dim("Tag:")} ${color.cyan(stone.tag)}`);
  if (stone.major.length) lines.push(`  ${color.red("Major:")} ${stone.major.join(", ")}`);
  if (stone.minor.length) lines.push(`  ${color.yellow("Minor:")} ${stone.minor.join(", ")}`);
  if (stone.patch.length) lines.push(`  ${color.green("Patch:")} ${stone.patch.join(", ")}`);
  if (!verbose || !stone.description) return lines.join("\n");

  lines.push(`  ${color.dim("Description:")}`);
  for (const line of stone.description.split("\n")) lines.push(`    ${color.dim(line)}`);
  return lines.join("\n");
}

export function renderStone(stone: Stone, path: string): string {
  const lines = [
    color.bold(`Stone: ${stone.id}`),
    color.dim(`Path: ${path}`),
    color.dim("-".repeat(SEPARATOR_LENGTH)),
    "",
    `${color.dim("Message:")} ${stone.message}`,
  ];
  if (stone.tag) lines.push(`${color.dim("Tag:")} ${color.cyan(stone.tag)}`);
  if (stone.description) lines.push(`${color.dim("Description:")} ${stone.description}`);
  lines.push("");

  for (const bump of BUMP_ORDER) {
    const packages = stone.getPackages(bump);
    if (packages.length > 0) lines.push(`${BUMP_COLORS[bump](bump)}: ${packages.join(", ")}`);
  }

  return lines.join("\n");
}

export function printMergeResult(mergedId: string, conflicts: readonly string[]): void {
  log.success(`Created merged stone: ${color.bold(mergedId)}`);
  if (conflicts.length === 0) return;

  note(
    `Resolved ${conflicts.length} package conflict(s) using highest bump type:\n` +
      conflicts.map((c) => `  ${color.dim("-")} ${c}`).join("\n"),
    color.yellow("Conflicts resolved"),
  );
}
