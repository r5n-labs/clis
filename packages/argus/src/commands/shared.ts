import { join } from "node:path";
import { args, UsageError } from "@r5n/cli-core";
import { createAnalysis } from "../composition/analysis";
import { loadConfig } from "../config/loader";
import type { LoadedConfig } from "../config/types";
import { collectChanges } from "../contexts/ChangeContextBuilder";
import type { ReviewPlan } from "../domain/review-plan";
import { endpointIdentity } from "../providers/create-evaluator";
import { ProjectScanner } from "../services/ProjectScanner";
import { ReviewPlanner } from "../services/ReviewPlanner";
import { EvaluationStore } from "../storage/EvaluationStore";
import { validateStringOptions } from "./options";

export const reviewArgs = args({
  config: { type: "string", description: "Path to config.json (otherwise discovered upwards)" },
  base: { type: "string", description: "Git revision to compare with the working tree for change questions" },
});

export function loadReview(options: { config?: string; base?: string }): {
  loaded: LoadedConfig;
  store: EvaluationStore;
} {
  validateStringOptions(options, ["config", "base"]);
  const loaded = loadConfig(options.config);
  const store = new EvaluationStore(join(loaded.stateDir, "cache"));
  return { loaded, store };
}

export async function prepareReview(loaded: LoadedConfig, store: EvaluationStore, base?: string): Promise<ReviewPlan> {
  if (loaded.config.questions.changes.length && !base)
    throw new UsageError(
      "Change questions require --base <git-revision>",
      "Supply a base revision or remove questions.changes from the config",
    );
  const project = await new ProjectScanner(createAnalysis()).scan(
    loaded,
    loaded.config.questions.changes.length ? base : undefined,
  );
  if (loaded.config.questions.changes.length && base) project.targets.push(...(await collectChanges(loaded, project)));
  return new ReviewPlanner(store, endpointIdentity(loaded.config.model)).plan(project, loaded.config);
}
