import { Exit } from "@r5n/cli-core";
import { acceptCommand } from "../../domain/commands";
import { hashContract } from "../../domain/contract";
import type { AriConfig, Task, TaskRecord } from "../../domain/types";
import { localDirectoryIn } from "../local-knowledge";
import { commonDirectory, mainCheckoutOf } from "../repo";
import {
  contractFile,
  readActive,
  readConfig,
  readRecord,
  readTask,
  recordIds,
  stateDirectory,
  taskIds,
} from "../store";

export type ActiveWorkspace = {
  root: string;
  config: AriConfig;
  state: string;
  local: string;
  mainCheckout: string;
  task: Task | null;
  drift: string | null;
};

export type GitLocation = { state: string; common: string };

export async function openActiveWorkspace(root: string, located?: GitLocation): Promise<ActiveWorkspace> {
  const config = readConfig(root);
  const { common, state } = located ?? (await gitLocation(root));
  const local = localDirectoryIn(common);
  const idle = { config, drift: null, local, mainCheckout: mainCheckoutOf(common, root), root, state, task: null };
  const id = readActive(state)?.task ?? null;
  if (id === null) return idle;
  if (!taskIds(root).includes(id)) {
    if (recordIds(root).includes(id) && holds(readRecord(root, id))) throw missingContract(id);
    return idle;
  }
  const { contractText, task } = readTask(root, id, config);
  if (!holds(task.record)) return idle;
  return { ...idle, drift: contractDrift(task, contractText), task };
}

function holds({ status }: TaskRecord): boolean {
  return status === "active" || status === "blocked";
}

function missingContract(id: string): Exit {
  return new Exit(`the contract of the active task "${id}" is missing`, `Restore ${contractFile(id)}`);
}

async function gitLocation(root: string): Promise<GitLocation> {
  const [state, common] = await Promise.all([stateDirectory(root), commonDirectory(root)]);
  return { common, state };
}

export function contractDrift({ contract, record }: Task, contractText: string): string | null {
  if (record.contractHash === null || hashContract(contractText) === record.contractHash) return null;
  return `the contract of task "${contract.id}" changed after it was frozen; ask a person to accept the change ('${acceptCommand(contract.id)}') or restore ${contractFile(contract.id)}`;
}
