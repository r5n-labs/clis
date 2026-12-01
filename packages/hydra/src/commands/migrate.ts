import { args, color, Exit, log } from "@r5n/cli-core";
import { type MigratedPool, migrateProfiles, type SkippedProfile } from "../config/migrate";
import type { PoolConfig } from "../config/pools";
import { defineCommand } from "../define-command";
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

const JSON_INDENT = 2;

export type MigrateResult = { pools: Record<string, PoolConfig>; skipped: SkippedProfile[] };

export const migrate = defineCommand({
  name: "migrate",
  description: "Print v2 pools for this home's 0.x profiles",
  args: migrateArgs,
  json: true,
  examples: ["hydra migrate --dry-run", "hydra migrate --dry-run --json"],
  run: async (ctx) => {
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
    const pools = Object.fromEntries(migration.pools.map(({ name, pool }) => [name, pool]));
    const result: MigrateResult = { pools, skipped: migration.skipped };
    if (migration.pools.length === 0) {
      log.info(color.dim("No profile maps to a pool. Nothing was written."));
      ctx.output.result(result);
      return;
    }

    ctx.output.result(result, (printed) => JSON.stringify({ pools: printed.pools }, null, JSON_INDENT));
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
  },
});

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
