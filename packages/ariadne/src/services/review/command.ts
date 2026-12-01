import { Exit } from "@r5n/cli-core";
import type { AgentRef, AriConfig } from "../../domain/types";
import { selectAgent } from "../agent-process";
import { readActive, readConfig, readTask, stateDirectory } from "../store";
import { showTask } from "../workflow";
import { type ReviewOutcome, runReview } from "./run";

export type ReviewOptions = { agent?: string; model?: string; task?: string };
export type ReviewReport = Omit<ReviewOutcome, "evidence"> & { task: string; stage: string };

const FAILURE_EXIT_CODE = 1;

export async function reviewTask(root: string, options: ReviewOptions): Promise<ReviewReport> {
  const config = readConfig(root);
  const agent = selectAgent(config, { ...options, role: "review", route: reviewRoute(config) });
  const id = options.task ?? (await activeTask(root));
  const view = await showTask(root, id);
  const stage = view.stage ?? view.task.record.status;
  const { contractText } = readTask(root, id, config);
  const { evidence: _, ...outcome } = await runReview({ config, contractText, root, stage, task: view.task }, agent);
  return { ...outcome, stage, task: id };
}

function reviewRoute(config: AriConfig): AgentRef | null {
  if (config.routing.review !== null) return config.routing.review;
  const { agent, model } = config.review;
  return agent === undefined ? null : { agent, model: model ?? null };
}

async function activeTask(root: string): Promise<string> {
  const pointer = readActive(await stateDirectory(root));
  if (pointer !== null) return pointer.task;
  throw new Exit(
    "No task is active in this worktree",
    "Pass --task <id>, or run 'ari next' to see what to do",
    FAILURE_EXIT_CODE,
    { tag: "NoActiveTask" },
  );
}
