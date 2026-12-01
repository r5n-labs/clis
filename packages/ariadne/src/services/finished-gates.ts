import { Exit } from "@r5n/cli-core";
import { parseConfig } from "../domain/config";
import { availablePacks, gatesHash, parsePack } from "../domain/packs";
import type { AriConfig, Pack, Task } from "../domain/types";
import { CONFIG_PATH, packFile } from "./store";
import { fileAt } from "./task-history";

export type Gates = { packs: readonly Pack[]; config: AriConfig };
export type GateReference = { pack: Pack | null; exact: boolean };

export function currentGates({ packs }: Gates, task: Task): GateReference {
  return { exact: true, pack: packNamed(packs, task.contract.pack) };
}

export async function finishedGates(
  root: string,
  task: Task,
  today: Gates,
  finished: string | null,
): Promise<GateReference> {
  const { gatesHash: frozen } = task.record;
  const then = finished === null ? null : await gatesAt(root, finished, task.contract.pack);
  const known = [today, then].find((gates) => gates !== null && hashOf(gates, task) === frozen);
  if (known) return currentGates(known, task);
  return { exact: false, pack: packNamed((then ?? today).packs, task.contract.pack) };
}

async function gatesAt(root: string, commit: string, name: string): Promise<Gates | null> {
  const file = packFile(name);
  const pack = await fileAt(root, commit, file);
  const config = await fileAt(root, commit, CONFIG_PATH);
  try {
    return {
      config: parseConfig(config === null ? {} : JSON.parse(config)),
      packs: availablePacks(pack === null ? [] : [parsePack(pack, file)]),
    };
  } catch (error) {
    if (error instanceof Exit || error instanceof SyntaxError) return null;
    throw error;
  }
}

function hashOf({ config, packs }: Gates, task: Task): string | null {
  const pack = packNamed(packs, task.contract.pack);
  return pack === null ? null : gatesHash(pack, config);
}

function packNamed(packs: readonly Pack[], name: string): Pack | null {
  return packs.find((candidate) => candidate.name === name) ?? null;
}
