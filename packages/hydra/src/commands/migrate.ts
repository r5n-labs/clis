import { args, color, Exit, log, validateKnownArgs } from "@r5n/cli-core";
import { BaseCommand, type Ctx } from "../base-command";
import { type MigratedPool, migrateProfiles } from "../config/migrate";
import { GUEST_OS_NAMES } from "../drivers/catalogue";
import { HOME_FLAG } from "../home";

const migrateArgs = args({
  dryRun: {
    alias: "n",
    default: false,
    description: "Print the v2 pools for this home's 0.x profiles, write nothing",
    type: "boolean",
  },
});

type MigrateCtx = Ctx<typeof migrateArgs>;

const JSON_INDENT = 2;

export class MigrateCommand extends BaseCommand {
  name = "migrate";
  description = "Print v2 pools for this home's 0.x profiles";
  args = migrateArgs;

  async execute(ctx: MigrateCtx) {
    validateKnownArgs(ctx.args, migrateArgs, "Run 'hydra migrate --help' for supported options");
    if (!ctx.args.dryRun) {
      throw new Exit(
        "hydra migrate needs --dry-run",
        "It prints the v2 pools for this home's profiles and writes nothing",
      );
    }
    const profiles = ctx.config.get("profiles");
    if (Object.keys(profiles).length === 0) {
      throw new Exit("No profiles to migrate", `Select the home that holds them with ${HOME_FLAG}`);
    }

    const existing = ctx.config.get("pools") ?? {};
    const migration = migrateProfiles(profiles, { arch: process.arch, taken: Object.keys(existing) });
    const lines = [
      ...migration.pools.flatMap(poolLines),
      ...migration.skipped.map(({ profile, reason }) => `${color.bold(profile)} ${color.yellow("skipped")}: ${reason}`),
    ];
    log.info(lines.join("\n"));
    if (migration.pools.length === 0) {
      log.info(color.dim("No profile maps to a pool. Nothing was written."));
      return;
    }

    const pools = Object.fromEntries(migration.pools.map(({ name, pool }) => [name, pool]));
    console.log(JSON.stringify({ pools }, null, JSON_INDENT));
    const fleet = ctx.config.get("fleet") ? "" : `, with a fleet id in "fleet": { "id": "<name>" }`;
    log.info(
      color.dim(
        [
          `Nothing was written. To use these pools, add them to the pools in ${ctx.config.path}${fleet}.`,
          "They are secret-bearing because 0.x runners shared one host user; set secretBearing to false only for pools whose jobs hold no secrets.",
          "auto picks a driver per host (hydra driver list names it), and the resources are starting values to size to the jobs.",
        ].join("\n"),
      ),
    );
  }
}

function poolLines({ name, notes, pool, profile }: MigratedPool): string[] {
  const where = pool.runnerGroup ? `${pool.url} · runner group ${pool.runnerGroup}` : pool.url;
  const { cpus, diskGiB, memoryMiB } = pool.resources;
  return [
    `${color.bold(profile)} → pool ${color.bold(name)}`,
    `  ${where}`,
    `  labels ${pool.labels.join(", ")}`,
    `  ${GUEST_OS_NAMES[pool.guestOs]} guests · driver ${pool.driver} · demand ${pool.demand} · ceiling ${pool.ceiling} · ${cpus} CPUs, ${memoryMiB} MiB, ${diskGiB} GiB each`,
    ...notes.map((note) => color.dim(`  ${note}`)),
  ];
}
