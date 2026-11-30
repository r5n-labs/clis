import { color, positionals } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
import { BUMP_COLORS, BumpType, type Stone } from "../../domain";
import { openStoneManager, resolveStone } from "./resolve-stone";

const SEPARATOR_LENGTH = 40;

export const stoneShow = defineCommand({
  name: "show",
  description: "Show details of a specific stone",
  positionals: positionals({ id: { description: "Stone ID to display" } }),
  prompts: true,
  json: true,
  examples: ["sis stone show 0001-abcdefgh", "sis stone show 0001-abcdefgh --json"],
  run: async (ctx) => {
    const manager = openStoneManager(ctx.config);
    const stone = await resolveStone("show", ctx.positionals.id, manager, ctx.interactive);
    const path = manager.getFilePath(stone.id);

    ctx.output.result({ path, ...stone.toJson() }, () => renderStone(stone, path));
  },
});

function renderStone(stone: Stone, path: string): string {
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

  const bumpTypes = [
    { bump: BumpType.Major, packages: stone.major },
    { bump: BumpType.Minor, packages: stone.minor },
    { bump: BumpType.Patch, packages: stone.patch },
    { bump: BumpType.Dependency, packages: stone.dependency },
    { bump: BumpType.Snapshot, packages: stone.snapshot },
  ];

  for (const { bump, packages } of bumpTypes) {
    if (packages.length > 0) lines.push(`${BUMP_COLORS[bump](bump)}: ${packages.join(", ")}`);
  }

  return lines.join("\n");
}
