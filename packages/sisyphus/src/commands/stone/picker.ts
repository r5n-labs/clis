import { confirm, Exit, multiselect, type Output, select, text } from "@r5n/cli-core";
import { CLI_BIN } from "../../constants";
import type { Stone } from "../../domain";
import type { StoneManager } from "../../services";
import { deleteStones, editStone, mergeStones, showStone } from "./actions";
import { MINIMUM_MERGE_COUNT, type StoneMode } from "./mode";
import { NO_STONES_TEXT } from "./render";

type PickMode = Extract<StoneMode, { kind: "pick" }>;

type StoneAction = "delete" | "edit" | "merge" | "show";

const ACTION_LABELS: Record<StoneAction, string> = {
  delete: "Delete it",
  edit: "Edit its message",
  merge: "Merge it with other stones",
  show: "Show it",
};

export async function runPicker(manager: StoneManager, mode: PickMode, output: Output): Promise<void> {
  const stones = await manager.list();

  if (mode.action === "any") {
    if (stones.length === 0) return output.result([], () => NO_STONES_TEXT);
    return pickAnyAction(manager, stones, output);
  }

  if (stones.length === 0) throw new Exit(NO_STONES_TEXT, `Create one with '${CLI_BIN} version'`);

  switch (mode.action) {
    case "delete":
      return pickDelete(manager, stones, output);
    case "edit": {
      const stone = await pickStone(stones, "Select a stone to edit");
      return editStone(manager, stone, mode.message ?? (await promptMessage(stone.message)), output);
    }
    case "merge":
      return pickMerge(manager, await pickMergeStones(stones), mode, output);
  }
}

async function pickAnyAction(manager: StoneManager, stones: readonly Stone[], output: Output): Promise<void> {
  const stone = await pickStone(stones, "Select a stone");
  const actions: StoneAction[] =
    stones.length >= MINIMUM_MERGE_COUNT ? ["show", "edit", "merge", "delete"] : ["show", "edit", "delete"];
  const action = await select<StoneAction>({
    message: `What should happen to ${stone.id}?`,
    options: actions.map((value) => ({ label: ACTION_LABELS[value], value })),
  });

  switch (action) {
    case "show":
      return showStone(manager, stone, output);
    case "edit":
      return editStone(manager, stone, await promptMessage(stone.message), output);
    case "merge": {
      const others = await multiselect({
        message: `Select the stones to merge into ${stone.id}`,
        options: stoneOptions(stones.filter((candidate) => candidate.id !== stone.id)),
        required: true,
      });
      return pickMerge(manager, [stone, ...others], { delete: false }, output);
    }
    case "delete":
      return pickDelete(manager, [stone], output);
  }
}

async function pickDelete(manager: StoneManager, stones: readonly Stone[], output: Output): Promise<void> {
  const selected =
    stones.length === 1
      ? [...stones]
      : await multiselect({ message: "Select the stones to delete", options: stoneOptions(stones), required: true });
  const ids = selected.map((stone) => stone.id).join(", ");
  if (!(await confirm({ initialValue: false, message: `Delete ${ids}?` }))) return;

  return deleteStones(manager, selected, output);
}

async function pickMergeStones(stones: readonly Stone[]): Promise<Stone[]> {
  if (stones.length < MINIMUM_MERGE_COUNT) {
    throw new Exit(
      `Need at least ${MINIMUM_MERGE_COUNT} pending stones to merge`,
      `Create another with '${CLI_BIN} version'`,
    );
  }

  const selected = await multiselect({
    message: `Select the stones to merge (at least ${MINIMUM_MERGE_COUNT})`,
    options: stoneOptions(stones),
    required: true,
  });
  if (selected.length < MINIMUM_MERGE_COUNT) throw new Exit(`Select at least ${MINIMUM_MERGE_COUNT} stones to merge`);
  return selected;
}

async function pickMerge(
  manager: StoneManager,
  stones: readonly Stone[],
  mode: { delete: boolean; message?: string },
  output: Output,
): Promise<void> {
  const message = mode.message ?? (await promptMessage(""));
  const deleteOriginals =
    mode.delete || (await confirm({ initialValue: false, message: "Delete the original stones?" }));
  return mergeStones(manager, stones, message, deleteOriginals, output);
}

async function pickStone(stones: readonly Stone[], message: string): Promise<Stone> {
  return select({ message, options: stoneOptions(stones) });
}

function stoneOptions(stones: readonly Stone[]): { label: string; value: Stone }[] {
  return stones.map((stone) => ({ label: `${stone.id} - ${stone.message}`, value: stone }));
}

export async function promptMessage(current: string): Promise<string> {
  const message = await text({
    initialValue: current,
    message: "Stone message",
    placeholder: current || "feat: combined changes",
    validate: (value) => (value?.trim() ? undefined : "The message cannot be blank"),
  });
  return message.trim();
}
