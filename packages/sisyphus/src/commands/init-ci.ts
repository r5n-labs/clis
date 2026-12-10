import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { color, confirm, Exit, log, note, type Output, readTextIfPresent, UsageError } from "@r5n/cli-core";
import {
  type CiProvider,
  GITLAB_INCLUDE_INSTRUCTION,
  GITLAB_SISYPHUS_FILE,
  GITLAB_STAGE,
  generateWorkflows,
  hasGitLabJob,
  isWorkflowType,
  requireCiProvider,
  WORKFLOW_TYPES,
  type WorkflowType,
} from "../ci/CiGenerator";
import { detectProvider } from "../providers";
import type { ProviderConfig } from "../types";

const ALL_SELECTION = "all";

export const CI_SELECTIONS = [ALL_SELECTION, ...WORKFLOW_TYPES] as const;

const PROVIDER_LABELS: Record<CiProvider, string> = { github: "GitHub Actions", gitlab: "GitLab CI" };

const COMMIT_STEP = "Commit and push these files to enable the workflows.";

const NEXT_STEPS: Record<CiProvider, string[]> = {
  github: [
    'Enable "Allow GitHub Actions to create and approve pull requests" in Settings → Actions → General → Workflow permissions.',
    COMMIT_STEP,
  ],
  gitlab: [
    `Add the include and the ${GITLAB_STAGE} stage to your .gitlab-ci.yml (append ${GITLAB_STAGE} to an existing stages list):\n${GITLAB_INCLUDE_INSTRUCTION}`,
    "Add a GITLAB_TOKEN CI/CD variable (Personal Access Token with api + write_repository scopes); it is required for creating release merge requests. Settings → CI/CD → Variables",
    COMMIT_STEP,
  ],
};

export type InitCiContext = {
  args: { ci?: string; dryRun: boolean; yes: boolean };
  cli: { version?: string };
  interactive: boolean;
  output: Output;
  provider: ProviderConfig | undefined;
};

type WorkflowEntry = { path: string; content: string; exists: boolean };

type InitCiResult = {
  provider: string;
  sisyphusVersion: string;
  dryRun: boolean;
  files: WorkflowEntry[];
  nextSteps: string[];
};

export function parseCiSelection(value: string): WorkflowType[] {
  if (value === ALL_SELECTION) return [...WORKFLOW_TYPES];
  if (isWorkflowType(value)) return [value];
  throw new UsageError(`Invalid --ci value "${value}"`, `Use one of ${CI_SELECTIONS.join(", ")}`);
}

export async function runInitCi(ctx: InitCiContext, selection: readonly WorkflowType[]): Promise<void> {
  const sisyphusVersion = ctx.cli.version;
  if (!sisyphusVersion) throw new Error("The Sisyphus version is required to pin generated workflows");

  const provider = requireCiProvider(await detectProvider(ctx.provider));
  log.info(`Detected ${color.bold(PROVIDER_LABELS[provider])} repository\n`);

  const workflows = provider === "gitlab" ? await keepGitLabJobs(selection) : selection;
  const files = (await generateWorkflows(provider, sisyphusVersion, workflows)).map((file) => ({
    ...file,
    exists: existsSync(file.path),
  }));
  const result: InitCiResult = {
    dryRun: ctx.args.dryRun,
    files,
    nextSteps: NEXT_STEPS[provider],
    provider,
    sisyphusVersion,
  };

  if (ctx.args.dryRun) {
    for (const file of files) {
      log.info(`\n${color.bold(file.path)}${file.exists ? color.yellow(" (would overwrite)") : ""}:`);
      log.info(color.dim(file.content));
    }
    ctx.output.result(result);
    return;
  }

  const existing = files.filter((file) => file.exists).map((file) => file.path);
  if (existing.length > 0 && !ctx.args.yes && !(await confirmOverwrite(ctx.interactive, existing))) return;

  for (const file of files) {
    const dir = dirname(file.path);
    if (dir !== "." && !existsSync(dir)) await mkdir(dir, { recursive: true });
    await writeFile(file.path, file.content, "utf-8");
  }

  note(files.map((f) => `  ${color.green("+")} ${f.path}`).join("\n"), color.green("CI workflows created"));
  log.info(
    `Workflows install ${color.bold(`@r5n/sisyphus@${sisyphusVersion}`)}; run "sis init --ci <selection> --yes" again to upgrade them.`,
  );
  for (const step of result.nextSteps) log.info(step);
  ctx.output.result(result);
}

async function keepGitLabJobs(selection: readonly WorkflowType[]): Promise<WorkflowType[]> {
  const existing = await readTextIfPresent(GITLAB_SISYPHUS_FILE);
  if (existing === null) return [...selection];

  const kept = WORKFLOW_TYPES.filter((type) => !selection.includes(type) && hasGitLabJob(existing, type));
  for (const type of kept) {
    log.info(`Keeping the ${type} jobs already in ${GITLAB_SISYPHUS_FILE}`);
  }
  return WORKFLOW_TYPES.filter((type) => selection.includes(type) || kept.includes(type));
}

async function confirmOverwrite(interactive: boolean, existing: readonly string[]): Promise<boolean> {
  if (!interactive) {
    throw new Exit(
      `Workflows already exist: ${existing.join(", ")}`,
      "Use --yes to overwrite existing workflows, or --dry-run to preview them",
      1,
      { tag: "WorkflowsExist" },
    );
  }
  log.warn(`The following files already exist:\n${existing.map((f) => `  ${f}`).join("\n")}`);
  return confirm({ initialValue: false, message: "Overwrite existing files?" });
}
