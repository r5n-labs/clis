import {
  args,
  Cancel,
  type CommandContext,
  type ConfigManager,
  color,
  confirm,
  deepMerge,
  Exit,
  group,
  log,
  text,
  UsageError,
} from "@r5n/cli-core";
import { CLI_BIN, SISYPHUS_DEFAULT_CONFIG } from "../constants";
import { defineCommand } from "../define-command";
import type { DeepPartial, SisyphusConfig } from "../types";
import { CI_SELECTIONS, parseCiSelection, runInitCi } from "./init-ci";

const initArgs = args({
  changelog: { description: "Generate changelog for releases", type: "boolean" },
  ci: {
    description: `Install CI workflows instead of editing the config: ${CI_SELECTIONS.join(", ")}`,
    type: "string",
  },
  commitAuthor: { description: "Commit author name", type: "string" },
  commitEmail: { description: "Commit author email", type: "string" },
  commitMessage: { description: "Commit message template", type: "string" },
  createRelease: { description: "Create a release on git provider", type: "boolean" },
  default: {
    default: false,
    description: "Reset an existing config to the defaults (requires --force)",
    type: "boolean",
  },
  dryRun: {
    alias: "d",
    default: false,
    description: "With --ci, preview the workflows without writing",
    type: "boolean",
  },
  force: { alias: "f", default: false, description: "Merge the given values into an existing config", type: "boolean" },
  npm: { description: "Publish to NPM on release", type: "boolean" },
  push: { description: "Push commits and tags to remote on release", type: "boolean" },
  rootChangelog: { description: "Generate combined changelog for monorepo", type: "boolean" },
  single: { alias: "s", description: "Setup for single package (not monorepo)", type: "boolean" },
  tag: { alias: "t", description: "Default release tag", type: "string" },
  tags: { description: "Create git tags on release", type: "boolean" },
  yes: { alias: "y", default: false, description: "With --ci, overwrite existing workflows", type: "boolean" },
});

type InitSettings = {
  changelog?: boolean;
  commitAuthor?: string;
  commitEmail?: string;
  commitMessage?: string;
  createRelease?: boolean;
  npm?: boolean;
  push?: boolean;
  rootChangelog?: boolean;
  single?: boolean;
  tag?: string;
  tags?: boolean;
};

type InitContext = CommandContext<SisyphusConfig, typeof initArgs>;

type InitStatus = "created" | "updated" | "reset" | "unchanged";

type InitResult = { path: string; status: InitStatus; lastStone: SisyphusConfig["lastStone"] };

type Baseline = { lastStone: SisyphusConfig["lastStone"]; recorded: boolean };

const CONFIG_EXISTS_TAG = "ConfigExists";

export const init = defineCommand({
  name: "init",
  description: "Initialise or edit the Sisyphus config, or install CI workflows with --ci",
  tier: "advanced",
  args: initArgs,
  prompts: true,
  json: true,
  examples: [
    "sis init",
    "sis init --npm --tags --push",
    "sis init --npm --force",
    "sis init --default --force",
    "sis init --ci all --dry-run",
    "sis init --ci all --yes",
  ],
  run: async (ctx) => {
    const { ci, default: useDefault, dryRun, force, yes, ...settings } = ctx.args;
    const settingFlags = Object.entries(settings)
      .filter(([, value]) => value !== undefined)
      .map(([name]) => `--${toKebabCase(name)}`);

    if (ci !== undefined) {
      const conflicts = [...settingFlags, ...(force ? ["--force"] : []), ...(useDefault ? ["--default"] : [])];
      if (conflicts.length > 0) {
        throw new UsageError(
          `--ci cannot be combined with ${conflicts.join(", ")}`,
          "Install the workflows and edit the config in separate runs",
        );
      }
      const selection = parseCiSelection(ci);
      return runInitCi({ ...ctx, provider: ctx.config.get("provider") }, selection);
    }

    if (dryRun || yes) {
      throw new UsageError(`${dryRun ? "--dry-run" : "--yes"} requires --ci`, "Pass --ci all|create-stone|release");
    }

    if (useDefault) return resetToDefaults(ctx, settingFlags.length > 0, force);

    const hasSettings = settingFlags.length > 0;
    const exists = ctx.config.exists();
    const useForm = ctx.interactive && !hasSettings;
    if (exists && !force && !useForm) return keepExisting(ctx, hasSettings);

    const currentConfig = ctx.config.getAll();
    const values = useForm ? await runInitForm(currentConfig) : settings;
    ctx.config.save(deepMerge<SisyphusConfig>({ ...currentConfig }, mapSettingsToConfig(values)));
    return finish(ctx, exists ? "updated" : "created", (await recordBaseline(ctx.config)).lastStone);
  },
});

async function resetToDefaults(ctx: InitContext, hasSettings: boolean, force: boolean): Promise<void> {
  if (hasSettings) {
    throw new UsageError("--default cannot be combined with setting flags", "Reset first, then apply the settings");
  }

  const exists = ctx.config.exists();
  if (exists && !force) {
    throw new Exit(`Config already exists at ${ctx.config.path}`, "Pass --default --force to reset it", 1, {
      tag: CONFIG_EXISTS_TAG,
    });
  }

  const preserved = exists ? preservedState(ctx.config.getAll()) : {};
  ctx.config.save({ ...structuredClone(SISYPHUS_DEFAULT_CONFIG), ...preserved });
  return finish(ctx, exists ? "reset" : "created", (await recordBaseline(ctx.config)).lastStone);
}

async function keepExisting(ctx: InitContext, hasSettings: boolean): Promise<void> {
  if (hasSettings) {
    throw new Exit(`Config already exists at ${ctx.config.path}`, "Pass --force to merge these values into it", 1, {
      tag: CONFIG_EXISTS_TAG,
    });
  }

  const baseline = await recordBaseline(ctx.config);
  return finish(ctx, baseline.recorded ? "updated" : "unchanged", baseline.lastStone);
}

function toKebabCase(name: string): string {
  return name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}

function preservedState(config: SisyphusConfig): Partial<SisyphusConfig> {
  const { currentRelease, lastStone, stones } = config;
  return { ...(currentRelease && { currentRelease }), lastStone, stones };
}

function mapSettingsToConfig(v: InitSettings): DeepPartial<SisyphusConfig> {
  const defined = <T extends object>(obj: T) =>
    Object.fromEntries(Object.entries(obj).filter(([, val]) => val !== undefined));
  const hasKeys = (obj: object) => Object.keys(obj).length > 0;

  const commit = defined({ author: v.commitAuthor, email: v.commitEmail, message: v.commitMessage });
  const changelog = defined({ generate: v.changelog, root: v.rootChangelog });
  const release = defined({ createRelease: v.createRelease, npm: v.npm, push: v.push, tags: v.tags });

  return {
    ...defined({ single: v.single, tag: v.tag }),
    ...(hasKeys(commit) && { commit }),
    ...(hasKeys(changelog) && { changelog }),
    ...(hasKeys(release) && { release }),
  };
}

async function recordBaseline(config: ConfigManager<SisyphusConfig>): Promise<Baseline> {
  const current = config.get("lastStone");
  if (current?.commit) return { lastStone: current, recorded: false };

  const result = await Bun.$`git rev-parse --verify HEAD`.quiet().nothrow();
  const commit = result.exitCode === 0 ? result.stdout.toString().trim() : "";
  if (!commit) {
    const reason = result.stderr.toString().trim() || `git exited with ${result.exitCode}`;
    log.warn(
      `No release baseline recorded: HEAD does not resolve (${reason}). Run '${CLI_BIN} init' again after the first commit.`,
    );
    return { lastStone: current, recorded: false };
  }

  const lastStone = { commit, date: new Date().toISOString() };
  config.set("lastStone", lastStone);
  return { lastStone, recorded: true };
}

function finish(ctx: InitContext, status: InitStatus, lastStone: SisyphusConfig["lastStone"]): void {
  const result: InitResult = { lastStone, path: ctx.config.path, status };
  ctx.output.result(result, () => renderResult(result, ctx.cli.version));
}

function renderResult(result: InitResult, version: string | undefined): string {
  if (result.status === "unchanged") {
    return color.yellow(
      `Config already exists at ${result.path}. Pass setting flags with --force to change it, or use -i to edit it.`,
    );
  }

  const title = `${color.magenta(`${color.bold("Sisyphus ")}${color.underline(color.italic(`v${version ?? "unknown"}`))}`)}${color.green(" is set up to roll stones.")}`;
  return `${title}

You can now start by creating a new stone by running ${color.green(CLI_BIN)}${color.blue(" version")}
and following the prompts.

After you finished, you can release it by running ${color.green(CLI_BIN)}${color.blue(" roll")}`;
}

async function runInitForm(currentConfig: SisyphusConfig): Promise<InitSettings> {
  const values = await group(
    {
      changelog: () =>
        confirm({
          active: "Yes, generate changelog",
          inactive: "Skip changelog",
          initialValue: currentConfig.changelog?.generate ?? true,
          message: "Generate changelog for release?",
        }),
      configureCommit: () =>
        confirm({
          active: "Yes, configure commit",
          inactive: "Skip commit config",
          initialValue: !!(
            currentConfig.commit?.author ||
            currentConfig.commit?.email ||
            currentConfig.commit?.message
          ),
          message: "Configure commit for release? Default commit message is `release: <packageName@version>`",
        }),
      commitAuthor: ({ results: { configureCommit } }) =>
        configureCommit
          ? text({ initialValue: currentConfig.commit?.author ?? "", message: "Commit author", placeholder: "r5n-bot" })
          : undefined,
      commitEmail: ({ results: { configureCommit } }) =>
        configureCommit
          ? text({
              initialValue: currentConfig.commit?.email ?? "",
              message: "Commit author email",
              placeholder: "r5n-bot@users.noreply.github.com",
            })
          : undefined,
      commitMessage: ({ results: { configureCommit } }) =>
        configureCommit
          ? text({
              initialValue: currentConfig.commit?.message ?? "",
              message: "Commit message",
              placeholder: "release: <packageName@version>",
            })
          : undefined,
      createRelease: () =>
        confirm({
          active: "Yes, create a release",
          inactive: "Skip release creation",
          initialValue: currentConfig.release?.createRelease ?? false,
          message: "Create a release on git provider when releasing packages?",
        }),
      npm: () =>
        confirm({
          active: "Yes, publish packages to NPM",
          inactive: "Skip NPM release",
          initialValue: currentConfig.release?.npm ?? false,
          message: "Publish packages to NPM when releasing packages?",
        }),
      push: () =>
        confirm({
          active: "Yes, push to remote",
          inactive: "No, keep local",
          initialValue: currentConfig.release?.push ?? false,
          message: "Should `roll` command push commits and tags to remote?",
        }),
      rootChangelog: ({ results: { changelog } }) =>
        changelog
          ? confirm({
              active: "Yes, generate combined changelog",
              inactive: "Skip root changelog",
              initialValue: currentConfig.changelog?.root ?? false,
              message: "Generate combined changelog for monorepo?",
            })
          : undefined,
      single: () =>
        confirm({
          active: "Yes, setup for root package",
          inactive: "No, setup for monorepo workspace packages",
          initialValue: currentConfig.single ?? false,
          message: "Setup Sisyphus for only root package?",
        }),
      tag: () =>
        text({
          initialValue: currentConfig.tag ?? "latest",
          message: "Tag used when versioning packages. Leave `latest` if you are not sure.",
          placeholder: "latest",
        }),
      tags: () =>
        confirm({
          active: "Yes, create tags for the release",
          inactive: "Skip tags",
          initialValue: currentConfig.release?.tags ?? false,
          message: "Create tags for the release?",
        }),
    },
    {
      onCancel: () => {
        throw new Cancel();
      },
    },
  );

  return {
    changelog: values.changelog,
    commitAuthor: optionalString(values.commitAuthor),
    commitEmail: optionalString(values.commitEmail),
    commitMessage: optionalString(values.commitMessage),
    createRelease: values.createRelease,
    npm: values.npm,
    push: values.push,
    rootChangelog: optionalBoolean(values.rootChangelog),
    single: values.single,
    tag: values.tag,
    tags: values.tags,
  };
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function optionalBoolean(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}
