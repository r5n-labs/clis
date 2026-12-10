import { Exit, FAILURE_EXIT_CODE, UsageError } from "@r5n/cli-core";
import type { AgentRef, AriConfig } from "../../domain/types";
import { selectAgent } from "../agent-process";
import { ledgerFromEnvironment } from "../run-ledger/ledger";
import { readActive, readConfig, readTask, stateDirectory } from "../store";
import { showTask } from "../workflow";
import { type ArgusRequest, type ReviewOutcome, runReview } from "./run";

export type ReviewOptions = {
  agent?: string;
  model?: string;
  task?: string;
  argus?: boolean;
  argusVerdicts?: boolean;
  notify?: (message: string) => void;
};
export type ReviewReport = Omit<ReviewOutcome, "evidence"> & { task: string; stage: string };

export async function reviewTask(root: string, options: ReviewOptions): Promise<ReviewReport> {
  const config = readConfig(root);
  const agent = selectAgent(config, { ...options, role: "review", route: reviewRoute(config) });
  const id = options.task ?? (await activeTask(root));
  const view = await showTask(root, id);
  const stage = view.stage ?? view.task.record.status;
  const { contractText } = readTask(root, id, config);
  const argus = argusRequest(config, options);
  const ledger = await ledgerFromEnvironment(root, id);
  const target = { config, contractText, ledger, root, stage, task: view.task, ...(argus === null ? {} : { argus }) };
  const { evidence: _, ...outcome } = await runReview(target, agent);
  return { ...outcome, stage, task: id };
}

function argusRequest(config: AriConfig, options: ReviewOptions): ArgusRequest | null {
  if (options.argus === false && options.argusVerdicts === true) {
    throw new UsageError(
      "--argus-verdicts needs argus evidence, and --no-argus leaves it out",
      "Pass only one of them",
    );
  }
  if (options.argus === false) return null;
  const settings = config.review.argus;
  const flag = options.argusVerdicts === true && options.argus !== true ? "--argus-verdicts" : "--argus";
  if (settings === undefined && options.argus !== true && options.argusVerdicts !== true) return null;
  if (settings === undefined) {
    throw new Exit(
      `${flag} needs review.argus in .ari/config.json`,
      `Add "review": { "argus": { "config": "<path of the argus config>" } } to .ari/config.json, or leave out ${flag}`,
      FAILURE_EXIT_CODE,
      { tag: "ArgusNotConfigured" },
    );
  }
  const { verdicts: configured, ...plain } = settings;
  const verdicts = options.argusVerdicts ?? configured === true;
  return {
    argus: verdicts ? { ...plain, verdicts: true } : plain,
    explicit: options.argus === true,
    verdictsExplicit: options.argusVerdicts === true,
    ...(options.notify ? { notify: options.notify } : {}),
  };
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
