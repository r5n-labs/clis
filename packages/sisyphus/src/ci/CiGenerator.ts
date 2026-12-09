import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Exit } from "@r5n/cli-core";
import type { Provider } from "../providers";

export type WorkflowType = "create-stone" | "release";

export type CiProvider = Extract<Provider, "github" | "gitlab">;

export type WorkflowFile = { path: string; content: string };

export type WorkflowConfig = { name: string; description: string };

export const WORKFLOW_CONFIGS: Record<WorkflowType, WorkflowConfig> = {
  "create-stone": {
    description: "When a PR is merged, create stone and update release PR",
    name: "Handle PR merge (stone + release PR)",
  },
  release: { description: "When the release PR is merged, publish packages", name: "Publish release" },
};

export const WORKFLOW_TYPES = Object.keys(WORKFLOW_CONFIGS) as WorkflowType[];

const TEMPLATES_DIR = join(dirname(fileURLToPath(import.meta.url)), "templates");

export const VERSION_PLACEHOLDER = "__SISYPHUS_VERSION__";

const TEMPLATE_FILENAMES: Record<WorkflowType, string> = {
  "create-stone": "sis-create-stone.yml",
  release: "sis-release.yml",
};

const GITHUB_WORKFLOWS_DIR = ".github/workflows";
export const GITLAB_SISYPHUS_FILE = ".gitlab-ci-sisyphus.yml";
export const GITLAB_STAGE = "sisyphus";
export const GITLAB_INCLUDE_INSTRUCTION = `stages:\n  - build\n  - test\n  - deploy\n  - ${GITLAB_STAGE}\n\ninclude:\n  - local: '${GITLAB_SISYPHUS_FILE}'`;

export const GITLAB_JOB_KEYS: Record<WorkflowType, string> = { "create-stone": "handle-merge", release: "release" };

export const GITHUB_WORKFLOW_PATHS: Record<WorkflowType, string> = {
  "create-stone": join(GITHUB_WORKFLOWS_DIR, TEMPLATE_FILENAMES["create-stone"]),
  release: join(GITHUB_WORKFLOWS_DIR, TEMPLATE_FILENAMES.release),
};

export const GENERATED_WORKFLOW_PATHS: readonly string[] = [
  GITHUB_WORKFLOW_PATHS["create-stone"],
  GITHUB_WORKFLOW_PATHS.release,
  GITLAB_SISYPHUS_FILE,
];

const OUTPUT_PATHS: Record<CiProvider, (type: WorkflowType) => string> = {
  github: (type) => GITHUB_WORKFLOW_PATHS[type],
  gitlab: () => GITLAB_SISYPHUS_FILE,
};

export function isWorkflowType(value: string): value is WorkflowType {
  return value in WORKFLOW_CONFIGS;
}

export function hasGitLabJob(content: string, type: WorkflowType): boolean {
  return new RegExp(`^${GITLAB_JOB_KEYS[type]}:`, "m").test(content);
}

export function requireCiProvider(provider: Provider): CiProvider {
  if (provider === "github" || provider === "gitlab") return provider;
  throw new Exit(
    `CI generation is not supported for ${provider}`,
    'Sisyphus generates GitHub Actions and GitLab CI workflows; set the "provider" setting in .sisyphus/config.json when the origin host is self-hosted',
    1,
    { tag: "UnsupportedCiProvider" },
  );
}

export async function generateWorkflows(
  provider: CiProvider,
  sisyphusVersion: string,
  workflows: readonly WorkflowType[],
): Promise<WorkflowFile[]> {
  const files: WorkflowFile[] = [];

  for (const type of workflows) {
    const template = await readFile(join(TEMPLATES_DIR, provider, TEMPLATE_FILENAMES[type]), "utf-8");
    files.push({
      content: template.replaceAll(VERSION_PLACEHOLDER, sisyphusVersion),
      path: OUTPUT_PATHS[provider](type),
    });
  }

  if (provider === "github") return files;
  return [{ content: files.map((file) => file.content).join("\n"), path: GITLAB_SISYPHUS_FILE }];
}
