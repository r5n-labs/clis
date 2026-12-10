import { args, canPrompt, positionals } from "@r5n/cli-core";
import { CLI_BIN } from "../../constants";
import { defineCommand } from "../../define-command";
import { StoneManager } from "../../services";
import { requireInitialised } from "../config";
import { deleteStones, editStone, findStones, listStones, mergeStones, showStone } from "./actions";
import { resolveStoneMode } from "./mode";
import { promptMessage, runPicker } from "./picker";

export const stone = defineCommand({
  name: "stone",
  description: "List, show, edit, merge or delete pending stones",
  args: args({
    delete: { default: false, description: "Delete the given stones (with --merge: the originals)", type: "boolean" },
    merge: { default: false, description: "Merge the given stones into one", type: "boolean" },
    message: { alias: "m", description: "New message for the given stone or the merged stone", type: "string" },
    verbose: { default: false, description: "List the pending stones with their descriptions", type: "boolean" },
  }),
  positionals: positionals({ ids: { description: "Stone IDs", variadic: true } }),
  prompts: true,
  json: true,
  examples: [
    "sis stone",
    "sis stone --verbose",
    "sis stone 0001-abcdefgh",
    'sis stone 0001-abcdefgh -m "fix: clearer message"',
    'sis stone 0001-aaaaaaaa 0002-bbbbbbbb --merge -m "feat: combined" --delete',
    "sis stone 0001-aaaaaaaa 0002-bbbbbbbb --delete",
  ],
  run: async (ctx) => {
    const ability = { canPick: ctx.interactive, canPrompt: canPrompt(ctx) };
    const mode = resolveStoneMode(ctx.positionals.ids, ctx.args, ability);
    requireInitialised(ctx.config, CLI_BIN);
    const manager = new StoneManager(ctx.config);

    switch (mode.kind) {
      case "list":
        return listStones(manager, ctx.output, mode.verbose);
      case "pick":
        return runPicker(manager, mode, ctx.output);
      case "show": {
        const [stone] = await findStones(manager, [mode.id]);
        if (stone) showStone(manager, stone, ctx.output);
        return;
      }
      case "edit": {
        const [stone] = await findStones(manager, [mode.id]);
        if (stone) await editStone(manager, stone, mode.message, ctx.output);
        return;
      }
      case "merge": {
        const stones = await findStones(manager, mode.ids);
        const message = mode.message ?? (await promptMessage(""));
        return mergeStones(manager, stones, message, mode.delete, ctx.output);
      }
      case "delete":
        return deleteStones(manager, await findStones(manager, mode.ids), ctx.output);
    }
  },
});
