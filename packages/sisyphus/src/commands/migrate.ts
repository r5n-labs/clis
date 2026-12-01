import { args, type ConfigManager, canPrompt, color, confirm, Exit, log, note, spinner } from "@r5n/cli-core";
import { CLI_BIN } from "../constants";
import { defineCommand } from "../define-command";
import type { Stone, StoneData } from "../domain";
import { ChangesetParser, StoneManager } from "../services";
import type { ChangesetConfig, ChangesetContent } from "../services/ChangesetParser";
import type { SisyphusConfig } from "../types";

const SUMMARY_PREVIEW_LENGTH = 60;

type PlannedStone = { filename: string; data: StoneData };

type MigrateResult = {
  dryRun: boolean;
  created: string[];
  alreadyMigrated: string[];
  planned: string[];
  skipped: string[];
};

export const migrate = defineCommand({
  name: "migrate",
  description: "Migrate from changesets to sisyphus",
  args: args({
    dryRun: { alias: "d", default: false, description: "Preview migration without making changes", type: "boolean" },
    yes: { alias: "y", default: false, description: "Skip confirmation prompts", type: "boolean" },
  }),
  json: true,
  examples: ["sis migrate --dry-run", "sis migrate --yes"],
  run: async (ctx) => {
    const parser = new ChangesetParser();
    if (!(await parser.exists())) {
      throw new Exit("No .changeset directory found", "This command migrates existing changesets to sisyphus stones");
    }

    const { changesets, config, empty: skipped, errors } = await analyzeChangesets(parser);
    displayChangesets(changesets);
    if (skipped.length > 0) {
      log.info(color.dim(`Skipping empty changesets without package bumps: ${skipped.join(", ")}`));
    }
    if (config) displayConfigMapping(config);

    if (errors.length > 0) {
      throw new Exit(
        `Cannot migrate changesets:\n${errors.join("\n")}`,
        "Fix or remove these changeset files; no stones were created",
        1,
        { tag: "InvalidChangeset" },
      );
    }

    const manager = new StoneManager(ctx.config);
    const planned = collectStoneData(parser, changesets);
    const pending = await manager.list();
    const fresh = planned.filter((entry) => !isAlreadyMigrated(entry.data, pending));
    const alreadyMigrated = planned.filter((entry) => !fresh.includes(entry)).map((entry) => entry.filename);
    if (alreadyMigrated.length > 0) {
      log.info(color.dim(`Already migrated to pending stones: ${alreadyMigrated.join(", ")}`));
    }

    const plannedNames = fresh.map((entry) => entry.filename);
    if (ctx.args.dryRun) {
      note("No changes made", color.yellow("Dry run"));
      ctx.output.result<MigrateResult>({ alreadyMigrated, created: [], dryRun: true, planned: plannedNames, skipped });
      return;
    }

    if (fresh.length === 0) {
      note("Every changeset already has a pending stone", color.yellow("Nothing to migrate"));
      ctx.output.result<MigrateResult>({ alreadyMigrated, created: [], dryRun: false, planned: [], skipped });
      return;
    }

    if (!ctx.args.yes && !canPrompt(ctx)) {
      throw new Exit(
        "Non-interactive migration requires --yes",
        "Use --yes to migrate or --dry-run to preview without changes",
      );
    }
    if (
      !ctx.args.yes &&
      !(await confirm({ initialValue: true, message: `Migrate ${fresh.length} changeset(s) to stones?` }))
    ) {
      return;
    }

    const created = await createStones(manager, fresh);
    if (config) applyConfigMigration(ctx.config, config);
    displaySuccess(created);
    ctx.output.result<MigrateResult>({ alreadyMigrated, created, dryRun: false, planned: plannedNames, skipped });
  },
});

async function analyzeChangesets(parser: ChangesetParser) {
  const s = spinner();
  s.start("Analyzing changesets...");

  const result = await parser.parse();

  if (result.changesets.length === 0 && result.errors.length === 0) {
    s.stop("No changesets found");
    const hint = result.empty.length > 0 ? `Every changeset is empty: ${result.empty.join(", ")}` : undefined;
    throw new Exit("No changeset files to migrate", hint, 1, { tag: "NoChangesets" });
  }

  if (result.errors.length > 0) {
    s.error(`Found ${result.errors.length} changeset(s) that cannot be parsed`);
    return result;
  }

  s.stop(`Found ${color.bold(String(result.changesets.length))} changeset(s)`);
  return result;
}

function collectStoneData(parser: ChangesetParser, changesets: readonly ChangesetContent[]): PlannedStone[] {
  const planned: PlannedStone[] = [];
  const errors: string[] = [];

  for (const changeset of changesets) {
    try {
      planned.push({ data: parser.toStoneData(changeset), filename: changeset.filename });
    } catch (error) {
      if (!(error instanceof Exit)) throw error;
      errors.push(error.message);
    }
  }

  if (errors.length > 0) {
    throw new Exit(
      `Cannot migrate changesets:\n${errors.join("\n")}`,
      "Rewrite them as major, minor, or patch before migrating; no stones were created",
    );
  }

  return planned;
}

function stoneKey(data: {
  message: string;
  description?: string;
  major?: readonly string[];
  minor?: readonly string[];
  patch?: readonly string[];
}): string {
  const sorted = (names: readonly string[] | undefined) => [...(names ?? [])].sort();
  return JSON.stringify([
    data.message,
    data.description ?? "",
    sorted(data.major),
    sorted(data.minor),
    sorted(data.patch),
  ]);
}

function isAlreadyMigrated(data: StoneData, pending: readonly Stone[]): boolean {
  const key = stoneKey(data);
  return pending.some(
    (stone) =>
      stoneKey({
        description: stone.description,
        major: stone.major,
        message: stone.message,
        minor: stone.minor,
        patch: stone.patch,
      }) === key,
  );
}

async function createStones(manager: StoneManager, planned: readonly PlannedStone[]): Promise<string[]> {
  const s = spinner();
  s.start("Creating stones...");

  const created: string[] = [];
  for (const entry of planned) {
    const stone = await manager.create(entry.data);
    created.push(stone.id);
  }

  s.stop(`Created ${color.bold(String(created.length))} stone(s)`);
  return created;
}

function applyConfigMigration(config: ConfigManager<SisyphusConfig>, changesetConfig: ChangesetConfig): void {
  const s = spinner();
  s.start("Migrating config...");
  migrateConfig(config, changesetConfig);
  s.stop("Config migrated");
}

function displaySuccess(created: readonly string[]): void {
  const stonesList = created.map((id) => `  ${color.dim("-")} ${id}`).join("\n");

  note(
    `${stonesList}\n\n` +
      `Run ${color.green(`${CLI_BIN} stone list`)} to view stones\n` +
      `Run ${color.green(`${CLI_BIN} roll --preview`)} to see what will be released\n` +
      `Remove ${color.green(".changeset/")} once you have checked the stones`,
    color.green("Migration complete"),
  );
}

function displayChangesets(changesets: readonly ChangesetContent[]): void {
  for (const changeset of changesets) {
    const packages = Object.entries(changeset.packages)
      .map(([pkg, bump]) => {
        const bumpColor = bump === "major" ? color.red : bump === "minor" ? color.yellow : color.green;
        return `${pkg} ${color.dim("(")}${bumpColor(bump)}${color.dim(")")}`;
      })
      .join(", ");

    const summaryPreview =
      changeset.summary.length > SUMMARY_PREVIEW_LENGTH
        ? `${changeset.summary.slice(0, SUMMARY_PREVIEW_LENGTH)}...`
        : changeset.summary;

    log.info(
      `${color.dim(changeset.filename)}\n` +
        `  ${color.dim("Packages:")} ${packages}\n` +
        `  ${color.dim("Message:")} ${summaryPreview || color.dim("(empty)")}`,
    );
  }
}

function displayConfigMapping(config: ChangesetConfig): void {
  type Category = "migrate" | "info" | "unsupported";

  const rules: { category: Category; check: () => boolean; format: () => string }[] = [
    {
      category: "migrate",
      check: () => (config.ignore?.length ?? 0) > 0,
      format: () => `ignore: ${config.ignore?.join(", ")}`,
    },
    {
      category: "migrate",
      check: () => config.commit === true,
      format: () => "commit: enabled (will enable commit & push)",
    },
    {
      category: "migrate",
      check: () => config.access === "public",
      format: () => "access: public (will enable npm publishing)",
    },
    { category: "migrate", check: () => config.changelog === false, format: () => "changelog: disabled" },
    {
      category: "info",
      check: () => !!config.baseBranch && config.baseBranch !== "master",
      format: () => `baseBranch: ${config.baseBranch}`,
    },
    {
      category: "info",
      check: () => !!config.updateInternalDependencies,
      format: () => `updateInternalDependencies: ${config.updateInternalDependencies}`,
    },
    {
      category: "info",
      check: () => Array.isArray(config.changelog) || typeof config.changelog === "string",
      format: () => `changelog: ${Array.isArray(config.changelog) ? config.changelog[0] : config.changelog}`,
    },
    {
      category: "info",
      check: () => Array.isArray(config.commit) || typeof config.commit === "string",
      format: () => `commit: ${Array.isArray(config.commit) ? config.commit[0] : config.commit}`,
    },
    {
      category: "unsupported",
      check: () => (config.linked?.length ?? 0) > 0,
      format: () => `linked: ${config.linked?.length} group(s)`,
    },
    {
      category: "unsupported",
      check: () => (config.fixed?.length ?? 0) > 0,
      format: () => `fixed: ${config.fixed?.length} group(s)`,
    },
  ];

  const groups: Record<Category, { title: string; color: (s: string) => string; items: string[] }> = {
    info: { color: color.blue, items: [], title: "Info (not migrated)" },
    migrate: { color: color.green, items: [], title: "Will migrate" },
    unsupported: { color: color.yellow, items: [], title: "Not yet supported" },
  };

  for (const rule of rules) {
    if (rule.check()) {
      groups[rule.category].items.push(color.dim(rule.format()));
    }
  }

  for (const group of [groups.migrate, groups.info, groups.unsupported]) {
    if (group.items.length > 0) {
      note(group.items.join("\n"), group.color(group.title));
    }
  }
}

function migrateConfig(config: ConfigManager<SisyphusConfig>, changesetConfig: ChangesetConfig): void {
  if (changesetConfig.ignore?.length) {
    const currentIgnore = config.get("ignore") ?? [];
    const merged = [...new Set([...currentIgnore, ...changesetConfig.ignore])];
    config.set("ignore", merged);
  }

  if (changesetConfig.commit === true) {
    const currentCommit = config.get("commit") ?? {};
    const currentRelease = config.get("release") ?? {};

    config.set("commit", { ...currentCommit, author: currentCommit.author ?? "Sisyphus" });
    config.set("release", { ...currentRelease, push: true });
  }

  if (changesetConfig.access === "public") {
    const currentRelease = config.get("release") ?? {};
    config.set("release", { ...currentRelease, npm: true });
  }

  if (changesetConfig.changelog === false) {
    const currentChangelog = config.get("changelog") ?? {};
    config.set("changelog", { ...currentChangelog, generate: false });
  }
}
