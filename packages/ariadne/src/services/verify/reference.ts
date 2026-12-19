import { gatesHash } from "../../domain/packs";
import type { AriConfig, Pack, Stage, Task } from "../../domain/types";
import { designArtifacts } from "../ari-paths";
import { type Gates, gatesAt, packNamed } from "../finished-gates";
import { hasCommit } from "../task-history";
import type { TaskHistory } from "./authority";
import type { VerifyContext } from "./context";

export type ReferencePair = { commit: string; pack: Pack; config: AriConfig };
export type References = {
  pack: string;
  pairs: ReferencePair[];
  exact: ReferencePair | null;
  fallback: ReferencePair | null;
  fork: AriConfig | null;
};

export async function referenceGates(context: VerifyContext, history: TaskHistory, task: Task): Promise<References> {
  const { window } = context;
  const name = task.contract.pack;
  const authority = history.authority?.commit ?? null;
  const commits = [
    history.base.commit,
    authority,
    history.started?.commit ?? null,
    history.finish?.commit ?? null,
    window.head,
  ];
  const pairs: ReferencePair[] = [];
  for (const commit of new Set(commits)) {
    const pair = commit === null ? null : pairOf(commit, await gatesOf(context, commit, name), name);
    if (pair !== null) pairs.push(pair);
  }
  const working = window.mode === "local" ? pairOf(window.head, context, name) : null;
  const listed = working === null ? pairs : [...pairs, working];
  const frozen = history.frozen.gatesHash;
  const exact = frozen === null ? null : (listed.find((pair) => gatesHash(pair.pack, pair.config) === frozen) ?? null);
  const fallback = listed.find((pair) => pair.commit === authority) ?? listed[0] ?? null;
  const fork = window.fork === null ? null : ((await gatesOf(context, window.fork, name))?.config ?? null);
  return { exact, fallback, fork, pack: name, pairs: listed };
}

export function gatesOf(context: VerifyContext, commit: string, name: string): Promise<Gates | null> {
  const key = JSON.stringify([commit, name]);
  const known = context.gates.get(key) ?? storedGates(context.root, commit, name);
  context.gates.set(key, known);
  return known;
}

export async function artifactsAt(context: VerifyContext, commit: string, pack: string, id: string): Promise<string[]> {
  const gates = await gatesOf(context, commit, pack);
  return designArtifacts(gates === null ? null : packNamed(gates.packs, pack), id);
}

export function chosenPair(references: References): ReferencePair | null {
  return references.exact ?? references.fallback;
}

export function stageOf(pair: ReferencePair, name: string): Stage | null {
  return pair.pack.stages.find((stage) => stage.name === name) ?? null;
}

async function storedGates(root: string, commit: string, name: string): Promise<Gates | null> {
  return (await hasCommit(root, commit)) ? gatesAt(root, commit, name) : null;
}

function pairOf(commit: string, gates: Gates | null, name: string): ReferencePair | null {
  const pack = gates === null ? null : packNamed(gates.packs, name);
  return gates === null || pack === null ? null : { commit, config: gates.config, pack };
}
