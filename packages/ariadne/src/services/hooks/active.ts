import type { AriConfig, Task } from "../../domain/types";
import { readActive, readConfig, readTask, stateDirectory, taskIds } from "../store";

export type ActiveWorkspace = { root: string; config: AriConfig; state: string; task: Task | null };

export async function openActiveWorkspace(root: string): Promise<ActiveWorkspace> {
  const config = readConfig(root);
  const state = await stateDirectory(root);
  const pointer = readActive(state);
  if (pointer === null || !taskIds(root).includes(pointer.task)) return { config, root, state, task: null };
  const { task } = readTask(root, pointer.task, config);
  const holding = task.record.status === "active" || task.record.status === "blocked";
  return { config, root, state, task: holding ? task : null };
}
