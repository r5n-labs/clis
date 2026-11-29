import { array, boolean, fail, number, object, string } from "banditypes";
import { describeGitHubTarget, type GitHubTarget } from "../providers/github-url";
import type { GitHubClient } from "./client";
import { runnersPath } from "./runners";

export type LabelledRunner = { busy: boolean; id: number; labels: string[]; name: string; status: string };

export type RestJitRunner = { encodedJitConfig: string; runner: LabelledRunner };

export type RestJitSetting = { labels: readonly string[]; name: string; runnerGroupId: number; workFolder?: string };

export const DEFAULT_RUNNER_GROUP_ID = 1;

const DEFAULT_WORK_FOLDER = "_work";

const idSchema = number().map((value) => (Number.isSafeInteger(value) && value > 0 ? value : fail()));
const labelledRunnerSchema = object({
  busy: boolean(),
  id: idSchema,
  labels: array(object({ name: string() })),
  name: string(),
  status: string(),
}).map(
  (runner): LabelledRunner => ({
    busy: runner.busy,
    id: runner.id,
    labels: runner.labels.map((label) => label.name),
    name: runner.name,
    status: runner.status,
  }),
);
const jitSchema = object({
  encoded_jit_config: string().map((value) => (value.trim() === "" ? fail() : value)),
  runner: labelledRunnerSchema,
}).map((jit): RestJitRunner => ({ encodedJitConfig: jit.encoded_jit_config, runner: jit.runner }));

export function jitConfigPath(target: GitHubTarget): string {
  return `${runnersPath(target)}/generate-jitconfig`;
}

export async function generateRunnerJit(
  client: GitHubClient,
  target: GitHubTarget,
  { labels, name, runnerGroupId, workFolder = DEFAULT_WORK_FOLDER }: RestJitSetting,
): Promise<RestJitRunner> {
  return client.request({
    body: { labels: [...labels], name, runner_group_id: runnerGroupId, work_folder: workFolder },
    method: "POST",
    operation: `Generate a just-in-time configuration for runner ${name} of ${describeGitHubTarget(target)}`,
    path: jitConfigPath(target),
    schema: jitSchema,
  });
}

export async function findLabelledRunner(
  client: GitHubClient,
  target: GitHubTarget,
  name: string,
): Promise<LabelledRunner | undefined> {
  const runners = await client.paginate({
    item: labelledRunnerSchema,
    key: "runners",
    operation: `Find the runner ${name} of ${describeGitHubTarget(target)}`,
    path: `${runnersPath(target)}?name=${encodeURIComponent(name)}`,
  });
  return runners.find((runner) => runner.name === name);
}
