import { afterEach } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { isolatedGitEnv, runProcess, runProcessSync } from "@r5n/cli-core/testing";
import { createAnalysis } from "../src/composition/analysis";
import type { LoadedConfig } from "../src/config/types";
import { parseQuestion } from "../src/config/validation";
import type { ContextMode } from "../src/domain/question";
import type { ApiPayload, ReviewPlan } from "../src/domain/review-plan";
import { defaultConfig } from "../src/presets";
import type { ApiResponse } from "../src/providers/systemone/schemas";
import { ProjectScanner } from "../src/services/ProjectScanner";
import { RequestBatcher } from "../src/services/RequestBatcher";
import { ReviewPlanner } from "../src/services/ReviewPlanner";
import { ReviewRunner } from "../src/services/ReviewRunner";
import { EvaluationStore } from "../src/storage/EvaluationStore";

const directories: string[] = [];
const CLI = resolve(import.meta.dir, "../src/cli.ts");

const UNSET_PROVIDER_ENV = {
  TYPESAFE_API_KEY: "",
  CLOUDFLARE_ACCOUNT_ID: "",
  CLOUDFLARE_API_TOKEN: "",
  CLOUDFLARE_AUTH_TOKEN: "",
  TYPESAFE_API_URL: "",
  CLEF_API_URL: "",
  CLEF_API_KEY: "",
  CLEF_FLASH_API_URL: "",
  CLEF_FLASH_API_KEY: "",
};

export async function runCommand(
  command: string[],
  options: { cwd?: string; env?: Record<string, string | undefined> } = {},
) {
  const env = { ...Bun.env, ...UNSET_PROVIDER_ENV, ...options.env };
  const { exitCode, stderr, stdout } = await runProcess(command, { cwd: options.cwd, env });
  return { stdout, stderr, code: exitCode };
}

export function cli(cwd: string, args: string[], env: Record<string, string | undefined> = {}) {
  return runCommand(["bun", CLI, ...args], { cwd, env });
}

export function gitInput(cwd: string, input: string, ...args: string[]): string {
  const result = runProcessSync(["git", ...args], { cwd, env: isolatedGitEnv(), stdin: input });
  if (result.exitCode !== 0) throw new Error(`git ${args.join(" ")} failed in ${cwd}: ${result.stderr.trim()}`);
  return result.stdout.trim();
}

afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

export function fixture(preset: "naming" | "all" = "naming") {
  const directory = mkdtempSync(join(tmpdir(), "argus-test-"));
  directories.push(directory);
  const root = join(directory, "project");
  mkdirSync(root);
  const loaded: LoadedConfig = {
    root,
    stateDir: join(directory, "state"),
    path: join(directory, "state", "config.json"),
    config: defaultConfig(root, preset),
  };
  const store = new EvaluationStore(join(loaded.stateDir, "cache"));
  const plan = async (endpoint?: string) =>
    new ReviewPlanner(store, endpoint).plan(await new ProjectScanner(createAnalysis()).scan(loaded), loaded.config);
  return {
    directory,
    loaded,
    store,
    write(path: string, source: string) {
      const file = join(root, path);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, source);
    },
    plan,
    async evaluate(target?: ReviewPlan, choice?: string) {
      const evaluated = target ?? (await plan());
      await new ReviewRunner(store, { evaluate: async (payload) => response(payload, choice) }).run(
        evaluated,
        new RequestBatcher().batches(evaluated, loaded.config),
      );
      return evaluated;
    },
  };
}

export function choiceQuestion(
  id: string,
  context: ContextMode,
  instructions: string,
  criteria: Record<string, string> = { yes: "Yes", no: "No" },
  extra: Record<string, unknown> = {},
) {
  return parseQuestion({ id, type: "choice", context, instructions, criteria, ...extra });
}

export function response(payload: ApiPayload, selected?: string): ApiResponse {
  return {
    model: payload.model,
    answers: Object.fromEntries(
      Object.entries(payload.questions).map(([key, question]) => {
        const choices = Object.keys(question.criteria);
        const choice = selected ?? choices[0];
        if (!choice) throw new Error("Expected choices");
        return [
          key,
          {
            type: "choice",
            choice,
            confidence: 1,
            probabilities: Object.fromEntries(choices.map((option) => [option, option === choice ? 1 : 0])),
          },
        ];
      }),
    ),
    usage: { input_tokens: 100, output_tokens: 10 },
  };
}
