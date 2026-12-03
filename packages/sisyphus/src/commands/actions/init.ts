import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { args, type CommandContext, color, confirm, Exit, log, multiselect, note } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
import { detectProvider } from "../../providers";
import type { SisyphusConfig } from "../../types";
import {
  type CiProvider,
  GITLAB_INCLUDE_INSTRUCTION,
  GITLAB_STAGE,
  generateWorkflows,
  requireCiProvider,
  WORKFLOW_CONFIGS,
  type WorkflowType,
} from "./CiGenerator";

const PROVIDER_LABELS: Record<CiProvider, string> = { github: "GitHub Actions", gitlab: "GitLab CI" };

const ALL_WORKFLOWS = Object.keys(WORKFLOW_CONFIGS) as WorkflowType[];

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

const initArgs = args({
  all: { alias: "a", default: false, description: "Install all workflows", type: "boolean" },
  createStone: { default: false, description: "Install create-stone workflow", type: "boolean" },
  dryRun: { alias: "d", default: false, description: "Preview without writing files", type: "boolean" },
  release: { default: false, description: "Install release workflow", type: "boolean" },
  yes: { alias: "y", default: false, description: "Overwrite existing workflows without asking", type: "boolean" },
});

type InitContext = CommandContext<SisyphusConfig, typeof initArgs>;

type WorkflowEntry = { path: string; content: string; exists: boolean };

type ActionsInitResult = {
  provider: string;
  sisyphusVersion: string;
  dryRun: boolean;
  files: WorkflowEntry[];
  nextSteps: string[];
};

export const actionsInit = defineCommand({
  name: "init",
  description: "Set up CI workflows for automated releases",
  args: initArgs,
  prompts: true,
  json: true,
  examples: ["sis actions init --all --dry-run", "sis actions init --all --yes"],
  run: async (ctx) => {
    const sisyphusVersion = ctx.cli.version;
    if (!sisyphusVersion) throw new Error("The Sisyphus version is required to pin generated workflows");

    const provider = requireCiProvider(await detectProvider(ctx.config.get("provider")));

    log.info(`Detected ${color.bold(PROVIDER_LABELS[provider])} repository\n`);

    const selected = await selectWorkflows(ctx);
    if (selected.length === 0) {
      log.info(color.dim("No workflows selected"));
      ctx.output.result<ActionsInitResult>({
        dryRun: ctx.args.dryRun,
        files: [],
        nextSteps: [],
        provider,
        sisyphusVersion,
      });
      return;
    }

    const files = (await generateWorkflows(provider, sisyphusVersion, selected)).map((file) => ({
      ...file,
      exists: existsSync(file.path),
    }));
    const existing = files.filter((file) => file.exists).map((file) => file.path);
    const result: ActionsInitResult = {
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

    if (existing.length > 0 && !ctx.args.yes && !(await confirmOverwrite(ctx, existing))) return;

    for (const file of files) {
      const dir = dirname(file.path);
      if (dir !== "." && !existsSync(dir)) await mkdir(dir, { recursive: true });
      await writeFile(file.path, file.content, "utf-8");
    }

    note(files.map((f) => `  ${color.green("+")} ${f.path}`).join("\n"), color.green("CI workflows created"));
    log.info(`Workflows install ${color.bold(`@r5n/sisyphus@${sisyphusVersion}`)}; run this command again to upgrade.`);
    for (const step of result.nextSteps) log.info(step);
    ctx.output.result(result);
  },
});

async function confirmOverwrite(ctx: InitContext, existing: readonly string[]): Promise<boolean> {
  if (!ctx.interactive) {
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

async function selectWorkflows(ctx: InitContext): Promise<WorkflowType[]> {
  const fromFlags = getWorkflowsFromFlags(ctx);
  if (fromFlags.length > 0) return fromFlags;

  if (!ctx.interactive) {
    throw new Exit("No workflows specified", "Use --all or specify workflows with --create-stone, --release");
  }

  return multiselect({
    initialValues: ALL_WORKFLOWS,
    message: "Select workflows to create",
    options: Object.entries(WORKFLOW_CONFIGS).map(([key, config]) => ({
      hint: config.description,
      label: config.name,
      value: key as WorkflowType,
    })),
    required: false,
  });
}

function getWorkflowsFromFlags(ctx: InitContext): WorkflowType[] {
  if (ctx.args.all) return ALL_WORKFLOWS;

  const selected: WorkflowType[] = [];
  if (ctx.args.createStone) selected.push("create-stone");
  if (ctx.args.release) selected.push("release");
  return selected;
}
