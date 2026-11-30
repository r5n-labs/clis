import { args, color } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
import type { Stone } from "../../domain";
import { openStoneManager } from "./resolve-stone";

export const stoneList = defineCommand({
  name: "list",
  description: "List all pending stones",
  args: args({ verbose: { alias: "v", default: false, description: "Show detailed info", type: "boolean" } }),
  json: true,
  examples: ["sis stone list", "sis stone list --json"],
  run: async (ctx) => {
    const manager = openStoneManager(ctx.config);
    const stones = await manager.list();
    const documents = stones.map((stone) => ({ path: manager.getFilePath(stone.id), ...stone.toJson() }));

    ctx.output.result(documents, () => renderStones(stones, ctx.args.verbose));
  },
});

function renderStones(stones: readonly Stone[], verbose: boolean): string {
  if (stones.length === 0) return "No pending stones found";

  const header = `Found ${color.bold(String(stones.length))} pending stone${stones.length > 1 ? "s" : ""}`;
  return `${header}\n\n${stones.map((stone) => formatStone(stone, verbose)).join("\n\n")}`;
}

function formatStone(stone: Stone, verbose: boolean): string {
  const lines = [`${color.dim("-")} ${color.bold(stone.id)}`, `  ${color.dim("Message:")} ${stone.message}`];

  if (stone.tag) lines.push(`  ${color.dim("Tag:")} ${color.cyan(stone.tag)}`);
  if (stone.major.length) lines.push(`  ${color.red("Major:")} ${stone.major.join(", ")}`);
  if (stone.minor.length) lines.push(`  ${color.yellow("Minor:")} ${stone.minor.join(", ")}`);
  if (stone.patch.length) lines.push(`  ${color.green("Patch:")} ${stone.patch.join(", ")}`);

  if (verbose && stone.description) {
    lines.push(`  ${color.dim("Description:")}`);
    for (const line of stone.description.split("\n")) lines.push(`    ${color.dim(line)}`);
  }

  return lines.join("\n");
}
