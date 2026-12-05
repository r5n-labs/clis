import { args, color, confirm, Exit, log, multiselect, note, positionals, text } from "@r5n/cli-core";
import { CLI_BIN } from "../../constants";
import { defineCommand } from "../../define-command";
import { Stone } from "../../domain";
import type { StoneManager } from "../../services";
import { openStoneManager } from "./resolve-stone";

const MINIMUM_MERGE_COUNT = 2;

export const stoneMerge = defineCommand({
  name: "merge",
  description: "Merge multiple stones into one",
  args: args({
    delete: { default: false, description: "Delete original stones after merge", type: "boolean" },
    message: { alias: "m", description: "Commit message for merged stone", type: "string" },
  }),
  positionals: positionals({ ids: { description: "Stone IDs to merge (at least 2)", variadic: true } }),
  prompts: true,
  json: true,
  examples: ['sis stone merge 0001-aaaaaaaa 0002-bbbbbbbb -m "feat: combined" --delete'],
  run: async (ctx) => {
    const manager = openStoneManager(ctx.config);
    const stones = await resolveStones(manager, ctx.positionals.ids, ctx.interactive);
    const message = await resolveMessage(ctx.args.message, ctx.interactive);

    const { stone, conflicts, errors } = Stone.merge(stones, message);
    if (errors.length > 0) {
      throw new Exit("Selected stones cannot be merged", errors.join("\n"));
    }

    await manager.save(stone);

    const shouldDelete = await resolveDelete(ctx.args.delete, ctx.interactive);
    if (shouldDelete) for (const original of stones) await manager.delete(original.id);

    printResult(stone.id, conflicts);
    ctx.output.result({ conflicts, deleted: shouldDelete, id: stone.id, mergedFrom: stones.map((s) => s.id) });
  },
});

async function resolveStones(manager: StoneManager, ids: readonly string[], interactive: boolean): Promise<Stone[]> {
  const allStones = await manager.list();

  if (allStones.length < MINIMUM_MERGE_COUNT) throw new Exit("Need at least 2 stones to merge");

  if (interactive) return promptStones(allStones);

  if (ids.length < MINIMUM_MERGE_COUNT) {
    throw new Exit("Need at least 2 stone IDs", `Usage: ${CLI_BIN} stone merge <id1> <id2> [...] -m "message"`);
  }

  const selected = allStones.filter((s) => ids.includes(s.id));
  if (selected.length !== ids.length) {
    const foundIds = selected.map((s) => s.id);
    const missing = ids.filter((id) => !foundIds.includes(id));
    throw new Exit(`Stone(s) not found: ${missing.join(", ")}`);
  }

  return selected;
}

async function resolveMessage(message: string | undefined, interactive: boolean): Promise<string> {
  if (message) return message;

  if (!interactive) throw new Exit("--message is required in non-interactive mode");

  return text({ message: "Commit message for merged stone", placeholder: "feat: combined changes" });
}

async function resolveDelete(requested: boolean, interactive: boolean): Promise<boolean> {
  if (requested) return true;
  return interactive ? confirm({ initialValue: false, message: "Delete original stones?" }) : false;
}

async function promptStones(allStones: Stone[]): Promise<Stone[]> {
  const options = allStones.map((s) => ({ label: `${s.id} - ${s.message}`, value: s }));
  const selected = await multiselect({ message: "Select stones to merge (at least 2)", options, required: true });

  if (selected.length < MINIMUM_MERGE_COUNT) throw new Exit("Need to select at least 2 stones");

  return selected;
}

function printResult(mergedId: string, conflicts: readonly string[]): void {
  log.success(`Created merged stone: ${color.bold(mergedId)}`);

  if (conflicts.length === 0) return;

  note(
    `Resolved ${conflicts.length} package conflict(s) using highest bump type:\n` +
      conflicts.map((c) => `  ${color.dim("-")} ${c}`).join("\n"),
    color.yellow("Conflicts resolved"),
  );
}
