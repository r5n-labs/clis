import {
  args,
  type CommandContext,
  color,
  confirm,
  Exit,
  log,
  multiselect,
  note,
  positionals,
  text,
  UsageError,
} from "@r5n/cli-core";
import { CLI_BIN } from "../constants";
import { defineCommand } from "../define-command";
import { BUMP_COLORS, BumpType, nonEmpty, Package, Stone, type StoneData } from "../domain";
import { isPrereleaseTag, PRERELEASE_TAG_HINT } from "../domain/prerelease-tag";
import {
  CommitAnalyzer,
  collectDependents,
  dependentsOptions,
  isIgnoredPackage,
  StoneManager,
  WorkspaceScanner,
} from "../services";
import type { SisyphusConfig } from "../types";
import { runFromPr } from "./version-from-pr";
import { normaliseNonEmpty, parseBump, parsePackageList } from "./version-input";

const versionPositionals = positionals({
  message: { description: "Stone message (commit message)" },
  description: { description: "Stone description (optional details)" },
});

const versionArgs = args({
  all: { alias: "a", default: false, description: "Select all (filtered) packages without prompting", type: "boolean" },
  bump: { alias: "b", description: "Bump type applied to all selected packages (major|minor|patch)", type: "string" },
  dryRun: { alias: "d", default: false, description: "Preview without writing files", type: "boolean" },
  filter: { alias: "f", description: "Filter packages by name", type: "string" },
  fromCommits: { default: false, description: "Generate stones from conventional commits", type: "boolean" },
  fromPr: { default: false, description: "Create the stone from a pull or merge request", type: "boolean" },
  major: { alias: "M", description: "Packages for major bump (comma-separated)", type: "string" },
  message: { description: "Stone message (skips the message prompt)", type: "string" },
  minor: { alias: "m", description: "Packages for minor bump (comma-separated)", type: "string" },
  packages: { description: "With --from-pr, keep only these affected packages (comma-separated)", type: "string" },
  patch: { alias: "p", description: "Packages for patch bump (comma-separated)", type: "string" },
  tag: { alias: "t", description: "Prerelease tag (e.g. beta, alpha)", type: "string" },
  url: { description: "With --from-pr, the pull or merge request URL", type: "string" },
  yes: { alias: "y", default: false, description: "Skip confirmation prompts", type: "boolean" },
});

type VersionContext = CommandContext<SisyphusConfig, typeof versionArgs, typeof versionPositionals>;

type VersionStone = StoneData & { id?: string };

type VersionResult = { dryRun: boolean; stones: VersionStone[] };

type PackageSelection = { major: string[]; minor: string[]; patch: string[] };

type NormalizedVersionInput = {
  bump?: string;
  description?: string;
  filter?: string;
  hasManualSelection: boolean;
  message?: string;
  packageSelection: PackageSelection;
  packageSelectionSupplied: boolean;
  tag?: string;
};

export const version = defineCommand({
  name: "version",
  description: "Create a new version stone",
  args: versionArgs,
  positionals: versionPositionals,
  prompts: true,
  json: true,
  examples: [
    "sis version",
    'sis version --bump minor --all --message "feat: update everything" --yes',
    'sis version --minor @org/core --patch @org/utils --message "feat: update core" --yes --json',
    "sis version --from-commits --dry-run",
    "sis version --from-pr --url https://github.com/org/repo/pull/123 --yes --json",
  ],
  run: async (ctx) => {
    rejectPrFlagConflicts(ctx);
    if (ctx.args.fromPr) return runFromPr(ctx);

    const input = normalizeInput(ctx);
    validateFromCommitsInput(ctx, input);
    if (!ctx.args.fromCommits) validateManualSelectionInput(ctx, input);

    const created = ctx.args.fromCommits
      ? await executeFromCommits(ctx, input)
      : ctx.interactive && !input.hasManualSelection
        ? await executeInteractive(ctx, input)
        : await executeDirect(ctx, input);
    ctx.output.result<VersionResult>({ dryRun: ctx.args.dryRun, stones: created });
  },
});

function rejectPrFlagConflicts(ctx: VersionContext): void {
  const { args, positionals } = ctx;
  if (!args.fromPr) {
    const prOnly = [args.url !== undefined && "--url", args.packages !== undefined && "--packages"].filter(isFlag);
    if (prOnly.length === 0) return;
    throw new UsageError(`${prOnly.join(" and ")} requires --from-pr`, "Pass --from-pr to create the stone from a PR");
  }

  const conflicts = [
    args.fromCommits && "--from-commits",
    args.all && "--all",
    args.major !== undefined && "--major",
    args.minor !== undefined && "--minor",
    args.patch !== undefined && "--patch",
    args.filter !== undefined && "--filter",
    args.tag !== undefined && "--tag",
    positionals.message !== undefined && "a positional message",
    positionals.description !== undefined && "a positional description",
  ].filter(isFlag);
  if (conflicts.length === 0) return;

  throw new UsageError(
    `--from-pr cannot be combined with ${conflicts.join(", ")}`,
    "--from-pr takes --url, --bump, --packages, --message, --dry-run and --yes",
  );
}

function isFlag(value: string | false): value is string {
  return value !== false;
}

function normalizeInput(ctx: VersionContext): NormalizedVersionInput {
  const packageSelectionSupplied =
    ctx.args.major !== undefined || ctx.args.minor !== undefined || ctx.args.patch !== undefined;
  const packageSelection: PackageSelection = {
    major: parsePackageList(ctx.args.major, "--major"),
    minor: parsePackageList(ctx.args.minor, "--minor"),
    patch: parsePackageList(ctx.args.patch, "--patch"),
  };
  validateExclusiveBumpGroups(packageSelection);

  const positionalMessageSupplied = ctx.positionals.message !== undefined;
  const flagMessageSupplied = ctx.args.message !== undefined;
  if (positionalMessageSupplied && flagMessageSupplied) {
    throw new UsageError("Message cannot be provided both positionally and with --message");
  }

  const messageSource = positionalMessageSupplied ? ctx.positionals.message : ctx.args.message;
  const bump = normaliseNonEmpty(ctx.args.bump, "--bump");
  const filter = normaliseNonEmpty(ctx.args.filter, "--filter");

  return {
    bump,
    description: ctx.positionals.description?.trim() || undefined,
    filter,
    hasManualSelection: bump !== undefined || packageSelectionSupplied || ctx.args.all,
    message: normaliseNonEmpty(messageSource, "Message"),
    packageSelection,
    packageSelectionSupplied,
    tag: normalizeTag(ctx.args.tag),
  };
}

function normalizeTag(value: string | undefined): string | undefined {
  const tag = normaliseNonEmpty(value, "--tag");
  if (tag === undefined || isPrereleaseTag(tag)) return tag;
  throw new UsageError("--tag must be a supported prerelease identifier", PRERELEASE_TAG_HINT);
}

const BUMP_GROUPS: readonly (keyof PackageSelection)[] = ["major", "minor", "patch"];

function validateExclusiveBumpGroups(selection: PackageSelection): void {
  const assignments = BUMP_GROUPS.flatMap((group) => selection[group].map((name) => ({ group, name })));
  const firstGroup = new Map<string, keyof PackageSelection>();

  for (const { group, name } of assignments) {
    const assigned = firstGroup.get(name);
    if (assigned) throw new UsageError(`Package "${name}" cannot be assigned to both --${assigned} and --${group}`);
    firstGroup.set(name, group);
  }
}

function validateFromCommitsInput(ctx: VersionContext, input: NormalizedVersionInput): void {
  if (!ctx.args.fromCommits) return;
  if (!input.hasManualSelection && input.message === undefined) return;

  throw new UsageError("--from-commits cannot be combined with --bump, --all, --major, --minor, --patch, or a message");
}

function validateManualSelectionInput(ctx: VersionContext, input: NormalizedVersionInput): void {
  if (ctx.args.all && input.bump === undefined) {
    throw new UsageError("--all requires a valid --bump", "Use --bump major, --bump minor, or --bump patch");
  }

  if (input.bump !== undefined && input.packageSelectionSupplied) {
    throw new UsageError("--bump cannot be combined with --major, --minor, or --patch");
  }

  parseBump(input.bump);
}

async function scanPackages(ctx: VersionContext, filter: string | undefined) {
  const scan = await WorkspaceScanner.scan({
    filter,
    single: ctx.config.get("single"),
    units: ctx.config.get("units"),
  });
  const ignore = ctx.config.get("ignore");
  const packageNames = scan.packageNames.filter((name) => !isIgnoredPackage(name, ignore));

  if (packageNames.length === 0) {
    throw new Exit("No packages found matching the criteria");
  }

  return { packageNames, packages: scan.packages };
}

async function executeInteractive(ctx: VersionContext, input: NormalizedVersionInput): Promise<VersionStone[]> {
  const { packages, packageNames } = await scanPackages(ctx, input.filter);
  const selection = await selectPackagesInteractive(packages, packageNames, input.tag);
  const message = input.message ?? (await promptMessage());
  const description = input.description ?? (await promptDescription());

  const stoneData = buildStoneData({ ctx, description, message, packages, selection, tag: input.tag });
  return createStone(ctx, stoneData, packages);
}

async function executeDirect(ctx: VersionContext, input: NormalizedVersionInput): Promise<VersionStone[]> {
  const message = input.message ?? (ctx.interactive ? await promptMessage() : undefined);
  if (!message) {
    throw new Exit("Message is required", 'Pass --message "..." or a positional message');
  }

  const { packages, packageNames } = await scanPackages(ctx, input.filter);
  const selection = resolveSelection(ctx, input, packageNames);
  validatePackages(selection, packages, packageNames, ctx.config.get("ignore"), input.filter);

  const stoneData = buildStoneData({
    ctx,
    description: input.description,
    message,
    packages,
    selection,
    tag: input.tag,
  });
  return createStone(ctx, stoneData, packages);
}

function resolveSelection(
  ctx: VersionContext,
  input: NormalizedVersionInput,
  packageNames: readonly string[],
): PackageSelection {
  const bump = input.bump;
  if (!bump) {
    return requirePackageSelection(input.packageSelection);
  }

  if (!ctx.args.all && !ctx.args.yes) {
    throw new UsageError("--bump selects every (filtered) package", "Confirm the selection with --all or --yes");
  }

  const names = [...packageNames];
  if (bump === BumpType.Major) return { major: names, minor: [], patch: [] };
  if (bump === BumpType.Minor) return { major: [], minor: names, patch: [] };
  return { major: [], minor: [], patch: names };
}

function requirePackageSelection(selection: PackageSelection): PackageSelection {
  const hasPackages = selection.major.length > 0 || selection.minor.length > 0 || selection.patch.length > 0;
  if (!hasPackages) {
    throw new UsageError(
      "At least one of --major (-M), --minor (-m), or --patch (-p) is required",
      "Or use --bump <type> with --all to select every package",
    );
  }

  return selection;
}

function validatePackages(
  selection: PackageSelection,
  packages: Map<string, Package>,
  allowedPackageNames: readonly string[],
  ignore: readonly string[],
  filter?: string,
): void {
  const allSelected = [...selection.major, ...selection.minor, ...selection.patch];
  const unknownPackages = allSelected.filter((name) => !packages.has(name));
  if (unknownPackages.length > 0) {
    throw new Exit(`Unknown packages: ${unknownPackages.join(", ")}`);
  }

  const ignoredPackages = allSelected.filter((name) => isIgnoredPackage(name, ignore));
  if (ignoredPackages.length > 0) {
    throw new Exit(
      `Packages are excluded by config.ignore: ${ignoredPackages.join(", ")}`,
      "Remove them from ignore before releasing them",
    );
  }

  const allowedPackages = new Set(allowedPackageNames);
  const filteredPackages = allSelected.filter((name) => !allowedPackages.has(name));
  if (filteredPackages.length > 0) {
    throw new Exit(`Packages do not match --filter "${filter}": ${filteredPackages.join(", ")}`);
  }
}

async function executeFromCommits(ctx: VersionContext, input: NormalizedVersionInput): Promise<VersionStone[]> {
  if (!ctx.config.get("lastStone")?.commit) {
    throw new Exit(
      "No release baseline recorded",
      `Run '${CLI_BIN} init' to record HEAD as the baseline once the repository has a commit (or complete one release) before using --from-commits`,
    );
  }

  const analyzer = new CommitAnalyzer(ctx.config);
  const commitGroups = await analyzer.analyze({ filter: input.filter, single: ctx.config.get("single") });

  if (commitGroups.length === 0) {
    log.info("No conventional commits found since last release");
    return [];
  }

  const { packages } = await scanPackages(ctx, input.filter);

  log.info(`Found ${color.bold(String(commitGroups.length))} commit group(s) to process`);

  const manager = new StoneManager(ctx.config);
  const stones: VersionStone[] = [];

  for (const group of commitGroups) {
    const stoneData = CommitAnalyzer.buildStoneData(group, packages, dependentsOptions(ctx.config, input.tag));
    stones.push(ctx.args.dryRun ? previewStone(ctx, stoneData, packages) : await createFromCommits(manager, stoneData));
  }

  if (!ctx.args.dryRun && stones.length > 0) {
    note(
      `Created ${color.bold(String(stones.length))} stone(s) from commits.\n` +
        `Run ${color.green(`${CLI_BIN} check`)} to see what will be released.`,
      color.green("Success"),
    );
  }

  return stones;
}

function previewStone(ctx: VersionContext, data: StoneData, packages: Map<string, Package>): VersionStone {
  logPreview(ctx, data, packages);
  return { ...data };
}

async function createFromCommits(manager: StoneManager, data: StoneData): Promise<VersionStone> {
  const stone = await manager.create(data);
  log.success(`Created stone: ${color.bold(stone.id)}`);
  return { ...data, id: stone.id };
}

async function selectPackagesInteractive(
  packages: Map<string, Package>,
  packageNames: readonly string[],
  tag?: string,
): Promise<PackageSelection> {
  const selected: string[] = [];
  const result: PackageSelection = { major: [], minor: [], patch: [] };

  for (const bumpType of [BumpType.Major, BumpType.Minor, BumpType.Patch]) {
    const available = packageNames.filter((name) => !selected.includes(name));
    if (available.length === 0) break;

    const choices = await promptPackages(bumpType, available, packages, tag);
    selected.push(...choices);

    if (bumpType === BumpType.Major) result.major = choices;
    else if (bumpType === BumpType.Minor) result.minor = choices;
    else result.patch = choices;
  }

  if (selected.length === 0) {
    throw new Exit("No packages selected");
  }

  return result;
}

async function promptPackages(
  bump: BumpType,
  available: readonly string[],
  packages: Map<string, Package>,
  tag?: string,
): Promise<string[]> {
  const colorFn = BUMP_COLORS[bump];
  const options = available.map((name) => {
    const pkg = packages.get(name);
    const label = pkg ? safeLabel(pkg, bump, tag) : name;
    return { label, value: name };
  });

  return multiselect({ message: `Select packages for ${color.bold(colorFn(bump))} bump`, options, required: false });
}

function safeLabel(pkg: Package, bump: BumpType, tag?: string): string {
  try {
    return pkg.withBump(bump, tag).label;
  } catch (error) {
    if (error instanceof Exit) return pkg.name;
    throw error;
  }
}

async function promptMessage(): Promise<string> {
  const message = await text({
    message: "Stone message (used as commit message)",
    placeholder: "feat: add new feature",
    validate: (value) => (value?.trim() ? undefined : "Message is required"),
  });
  return message.trim();
}

async function promptDescription(): Promise<string | undefined> {
  const result = await text({
    message: "Description (optional, press enter to skip)",
    placeholder: "Additional details about this change...",
  });

  return result?.trim() || undefined;
}

function buildStoneData(opts: {
  ctx: VersionContext;
  selection: PackageSelection;
  message: string;
  packages: Map<string, Package>;
  tag?: string;
  description?: string;
}): StoneData {
  const { ctx, selection, message, packages, tag, description } = opts;
  const seeds = [
    ...selection.major.map((name) => ({ bump: BumpType.Major, name })),
    ...selection.minor.map((name) => ({ bump: BumpType.Minor, name })),
    ...selection.patch.map((name) => ({ bump: BumpType.Patch, name })),
  ];
  const dependencyPackages = collectDependents(seeds, packages, dependentsOptions(ctx.config, tag));

  return {
    dependency: nonEmpty(dependencyPackages),
    description,
    major: nonEmpty(selection.major),
    message,
    minor: nonEmpty(selection.minor),
    patch: nonEmpty(selection.patch),
    tag,
  };
}

async function createStone(
  ctx: VersionContext,
  data: StoneData,
  packages: Map<string, Package>,
): Promise<VersionStone[]> {
  logPreview(ctx, data, packages);

  if (ctx.args.dryRun) return [{ ...data }];

  if (!ctx.args.yes && ctx.interactive && !(await confirm({ initialValue: true, message: "Create this stone?" }))) {
    return [];
  }

  const stone = await new StoneManager(ctx.config).create(data);

  note(
    `Run ${color.green(`${CLI_BIN} roll`)} to release packages\n` +
      `or create another stone with ${color.green(`${CLI_BIN} version`)}`,
    `Stone ${color.bold(stone.id)} ${color.green("created")}`,
  );
  return [{ ...data, id: stone.id }];
}

function logPreview(ctx: VersionContext, data: StoneData, packages: Map<string, Package>) {
  const lines: string[] = [];

  if (ctx.args.dryRun) {
    lines.push(color.bold(color.yellow("[dry-run]")));
  }

  lines.push(`${color.dim("Stone:")} ${color.bold(data.message)}`);
  if (data.tag) lines.push(`${color.dim("Tag:")} ${data.tag}`);

  for (const label of previewLabels(ctx, data, packages)) {
    lines.push(`  ${label}`);
  }

  log.step(lines.join("\n"));
}

function previewLabels(ctx: VersionContext, data: StoneData, packages: Map<string, Package>): string[] {
  const stone = Stone.create(data);

  try {
    return Package.applyStone(stone, packages, dependentsOptions(ctx.config).kinds).map((pkg) => pkg.label);
  } catch (error) {
    if (error instanceof Exit) return stone.allPackages.filter((name) => packages.has(name));
    throw error;
  }
}
