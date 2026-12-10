import { color, Exit, log, type Output } from "@r5n/cli-core";
import { CLI_BIN } from "../../constants";
import { Stone } from "../../domain";
import { STONE_ID_PATTERN, type StoneManager } from "../../services";
import { printMergeResult, renderStone, renderStones } from "./render";

export async function listStones(manager: StoneManager, output: Output, verbose: boolean): Promise<void> {
  const stones = await manager.list();
  const documents = stones.map((stone) => ({ path: manager.getFilePath(stone.id), ...stone.toJson() }));
  output.result(documents, () => renderStones(stones, verbose));
}

export async function findStones(manager: StoneManager, ids: readonly string[]): Promise<Stone[]> {
  const found: Stone[] = [];
  const missing: string[] = [];
  for (const id of ids) {
    const stone = STONE_ID_PATTERN.test(id) ? await manager.get(id) : null;
    if (stone) found.push(stone);
    else missing.push(id);
  }
  if (missing.length === 0) return found;

  throw new Exit(
    `Stone${missing.length > 1 ? "s" : ""} not found: ${missing.join(", ")}`,
    `Run '${CLI_BIN} stone' to list the pending stones`,
    1,
    { tag: "StoneNotFound" },
  );
}

export function showStone(manager: StoneManager, stone: Stone, output: Output): void {
  const path = manager.getFilePath(stone.id);
  output.result({ path, ...stone.toJson() }, () => renderStone(stone, path));
}

export async function editStone(manager: StoneManager, stone: Stone, message: string, output: Output): Promise<void> {
  await manager.save(stone.withMessage(message));
  log.success(`Updated the message of stone '${color.bold(stone.id)}'`);
  output.result({ id: stone.id, message });
}

export async function mergeStones(
  manager: StoneManager,
  stones: readonly Stone[],
  message: string,
  deleteOriginals: boolean,
  output: Output,
): Promise<void> {
  const { stone, conflicts, errors } = Stone.merge([...stones], message);
  if (errors.length > 0) throw new Exit("Selected stones cannot be merged", errors.join("\n"));

  await manager.save(stone);
  if (deleteOriginals) for (const original of stones) await manager.delete(original.id);

  printMergeResult(stone.id, conflicts);
  output.result({ conflicts, deleted: deleteOriginals, id: stone.id, mergedFrom: stones.map((s) => s.id) });
}

export async function deleteStones(manager: StoneManager, stones: readonly Stone[], output: Output): Promise<void> {
  for (const stone of stones) await manager.delete(stone.id);

  const ids = stones.map((stone) => stone.id);
  log.success(`Deleted ${ids.map((id) => `'${color.bold(id)}'`).join(", ")}`);
  output.result({ deleted: true, ids });
}
