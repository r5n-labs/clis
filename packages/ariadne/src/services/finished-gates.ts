import { Exit } from "@r5n/cli-core";
import { parseConfig } from "../domain/config";
import { availablePacks, gatesHash, parsePack } from "../domain/packs";
import type { AriConfig, Pack, Task } from "../domain/types";
import { CONFIG_PATH, packFile } from "./store";
import { fileAt } from "./task-history";

export type Gates = { packs: readonly Pack[]; config: AriConfig };
export type GateReference = { pack: Pack | null; exact: boolean };
export type GatesLoader = (commit: string) => Promise<Gates | null>;

export function currentGates({ packs }: Gates, task: Task): GateReference {
  return { exact: true, pack: packNamed(packs, task.contract.pack) };
}

export function matchesFrozenGates(gates: Gates, task: Task): boolean {
  const frozen = task.record.gatesHash;
  return frozen !== null && hashOf(gates, task) === frozen;
}

export async function finishedGates(
  task: Task,
  today: Gates | null,
  commits: readonly (string | null)[],
  load: GatesLoader,
): Promise<GateReference> {
  const stored: Gates[] = [];
  for (const commit of new Set(commits)) {
    const gates = commit === null ? null : await load(commit);
    if (gates !== null) stored.push(gates);
  }
  const candidates = today === null ? stored : [today, ...stored];
  const known = candidates.find((gates) => matchesFrozenGates(gates, task));
  if (known !== undefined) return currentGates(known, task);
  const fallback = stored[0] ?? today;
  return { exact: false, pack: fallback === null ? null : packNamed(fallback.packs, task.contract.pack) };
}

export async function gatesAt(root: string, commit: string, name: string): Promise<Gates | null> {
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

export function packNamed(packs: readonly Pack[], name: string): Pack | null {
  return packs.find((candidate) => candidate.name === name) ?? null;
}
