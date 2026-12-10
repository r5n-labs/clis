import { join } from "node:path";
import { args, UsageError } from "@r5n/cli-core";
import { createAnalysis } from "../composition/analysis";
import { loadConfig } from "../config/loader";
import type { LoadedConfig } from "../config/types";
import { CACHE_DIRECTORY } from "../constants";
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

export const scopedArgs = args({
  ...reviewArgs,
  only: {
    type: "string",
    description: "Plan only files matching these project-relative globs, one per line; answers keep their identity",
  },
});

export function loadReview(options: { config?: string; base?: string; only?: string }): {
  loaded: LoadedConfig;
  store: EvaluationStore;
  only?: string[];
} {
  validateStringOptions(options, ["config", "base", "only"]);
  const loaded = loadConfig(options.config);
  const store = new EvaluationStore(join(loaded.stateDir, CACHE_DIRECTORY));
  const only = options.only === undefined ? undefined : onlyGlobs(options.only);
  return { loaded, store, ...(only === undefined ? {} : { only }) };
}

function onlyGlobs(value: string): string[] {
  const globs = value
    .split("\n")
    .map((line) => line.replace(/\r$/, ""))
    .filter((line) => line.trim());
  if (globs.length) return globs;
  throw new UsageError("--only needs at least one glob", "Give project-relative globs, one per line");
}

export async function prepareReview(
  loaded: LoadedConfig,
  store: EvaluationStore,
  base?: string,
  only?: readonly string[],
): Promise<ReviewPlan> {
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
  return new ReviewPlanner(store, endpointIdentity(loaded.config.model)).plan(project, loaded.config, only);
}
