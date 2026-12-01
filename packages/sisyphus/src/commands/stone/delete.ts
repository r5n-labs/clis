import { color, confirm, log, positionals } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
import { openStoneManager, resolveStone } from "./resolve-stone";

export const stoneDelete = defineCommand({
  name: "delete",
  description: "Delete a pending stone",
  positionals: positionals({ id: { description: "Stone ID to delete" } }),
  prompts: true,
  json: true,
  examples: ["sis stone delete 0001-abcdefgh", "sis stone delete 0001-abcdefgh --json"],
  run: async (ctx) => {
    const manager = openStoneManager(ctx.config);
    const stone = await resolveStone("delete", ctx.positionals.id, manager, ctx.interactive);

    if (ctx.interactive && !(await confirm({ initialValue: false, message: `Delete stone '${stone.id}'?` }))) return;

    await manager.delete(stone.id);
    log.success(`Stone '${color.bold(stone.id)}' deleted`);
    ctx.output.result({ deleted: true, id: stone.id });
  },
});
