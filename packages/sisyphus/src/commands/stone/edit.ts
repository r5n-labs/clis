import { args, color, Exit, log, positionals, text } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
import { openStoneManager, resolveStone } from "./resolve-stone";

export const stoneEdit = defineCommand({
  name: "edit",
  description: "Edit a pending stone",
  args: args({ message: { alias: "m", description: "New commit message", type: "string" } }),
  positionals: positionals({ id: { description: "Stone ID to edit" } }),
  prompts: true,
  json: true,
  examples: ['sis stone edit 0001-abcdefgh -m "fix: clearer message"'],
  run: async (ctx) => {
    const manager = openStoneManager(ctx.config);
    const stone = await resolveStone("edit", ctx.positionals.id, manager, ctx.interactive);
    const message = await resolveMessage(ctx.args.message, ctx.interactive, stone.message);

    await manager.save(stone.withMessage(message));
    log.success(`Updated commit message for stone '${color.bold(stone.id)}'`);
    ctx.output.result({ id: stone.id, message });
  },
});

async function resolveMessage(message: string | undefined, interactive: boolean, current: string): Promise<string> {
  if (message) return message;

  if (!interactive) throw new Exit("--message is required in non-interactive mode");

  return text({ initialValue: current, message: "Commit message", placeholder: current });
}
