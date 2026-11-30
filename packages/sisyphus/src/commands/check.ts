import { args, color } from "@r5n/cli-core";
import { defineCommand } from "../define-command";
import type { Package, Stone } from "../domain";
import { BUMP_COLORS, BUMP_EMOJI, Stone as StoneModel } from "../domain";
import {
  dependentsOptions,
  isIgnoredPackage,
  predictStoneVersions,
  StoneManager,
  type StoneVersionPrediction,
  stripIgnoredFromStones,
  WorkspaceScanner,
} from "../services";
import type { DependencyKind } from "../types";

type CheckStone = { id: string; message: string; tag?: string; invalid?: string; packages: StoneVersionPrediction[] };

type CheckRelease = { releasable: boolean; errors: string[]; packages: StoneVersionPrediction[] };

type CheckReport = {
  config?: object;
  root: { name: string; version: string };
  packages: { name: string; version: string }[];
  stones: CheckStone[];
  release: CheckRelease;
};

type PlanInput = { packages: Map<string, Package>; ignore: readonly string[]; kinds: readonly DependencyKind[] };

const DEFAULT_VERSION = "0.0.0";

export const check = defineCommand({
  name: "check",
  description: "Show workspace packages, pending stones and the combined release",
  args: args({ config: { alias: "c", default: false, description: "Include config in output", type: "boolean" } }),
  json: true,
  examples: ["sis check", "sis check --json"],
  run: async (ctx) => {
    const single = ctx.config.get("single");
    const ignore = ctx.config.get("ignore") ?? [];
    const scan = await WorkspaceScanner.scan({ single });
    const rootScan = single ? null : await WorkspaceScanner.scan({ single: true });
    const root = rootScan?.packages.values().next().value ?? scan.packages.values().next().value;
    const stones = await new StoneManager(ctx.config).list();
    const plan: PlanInput = { ignore, kinds: dependentsOptions(ctx.config).kinds, packages: scan.packages };

    const report: CheckReport = {
      config: ctx.args.config ? ctx.config.getAll() : undefined,
      packages: scan.packageNames
        .filter((name) => !isIgnoredPackage(name, ignore))
        .map((name) => ({ name, version: scan.packages.get(name)?.version ?? DEFAULT_VERSION })),
      release: planCombinedRelease(stones, plan),
      root: { name: root?.name ?? "", version: root?.version ?? DEFAULT_VERSION },
      stones: stones.map((stone) => predictStone(stone, plan)),
    };

    ctx.output.result(report, renderReport);
  },
});

function predictStone(stone: Stone, plan: PlanInput): CheckStone {
  const prediction = predictStoneVersions(stone, plan.packages, plan.ignore, plan.kinds);

  if (prediction.kind === "invalid") {
    return { id: stone.id, invalid: prediction.message, message: stone.message, packages: [], tag: stone.tag };
  }

  return { id: stone.id, message: stone.message, packages: prediction.packages, tag: stone.tag };
}

function planCombinedRelease(stones: Stone[], plan: PlanInput): CheckRelease {
  if (stones.length === 0) return { errors: [], packages: [], releasable: false };

  const { stones: planned } = stripIgnoredFromStones(stones, plan.ignore);
  const merged = StoneModel.merge(planned, planned.map((stone) => stone.message).join("; "));
  if (merged.errors.length > 0) {
    return {
      errors: ["Pending stones conflict and cannot be released together", ...merged.errors],
      packages: [],
      releasable: false,
    };
  }

  const prediction = predictStoneVersions(merged.stone, plan.packages, plan.ignore, plan.kinds);
  if (prediction.kind === "invalid") return { errors: [prediction.message], packages: [], releasable: false };

  const packages = prediction.packages.filter((pkg) => !isIgnoredPackage(pkg.name, plan.ignore));
  return { errors: [], packages, releasable: packages.length > 0 };
}

function renderReport(report: CheckReport): string {
  const sections = [
    `${color.bold(color.green("Root package:"))} ${color.cyan(report.root.name)}${color.dim(`@${report.root.version}`)}`,
    [
      color.bold(color.green("Packages:")),
      ...report.packages.map((pkg) => ` ${color.dim("•")} ${color.cyan(pkg.name)}${color.dim(`@${pkg.version}`)}`),
    ].join("\n"),
  ];

  if (report.stones.length > 0) {
    sections.push(`${color.bold(color.green("Stones:"))}\n\n${report.stones.map(renderStone).join("\n\n")}`);
    sections.push(renderRelease(report.release));
  }

  if (report.config) {
    sections.push(`${color.bold(color.green("Config:"))}\n${color.dim(JSON.stringify(report.config, null, 2))}`);
  }

  sections.push(color.green("Sisyphus check complete."));
  return sections.join("\n\n");
}

function renderStone(stone: CheckStone): string {
  const lines = [`${color.bold("Stone:")} ${color.cyan(stone.id)}`];
  if (stone.tag) lines.push(`${color.dim("Tag:")} ${stone.tag}`);
  lines.push(`${color.dim("Message:")} ${stone.message}`, color.bold("Packages:"));

  if (stone.invalid) {
    lines.push(`  ${color.yellow(`invalid: ${stone.invalid}`)}`);
    return lines.join("\n");
  }

  lines.push(...stone.packages.map(renderPrediction));
  return lines.join("\n");
}

function renderRelease(release: CheckRelease): string {
  const title = color.bold(color.green("Combined release:"));

  if (release.errors.length > 0) {
    return [title, ...release.errors.map((error) => `  ${color.yellow(error)}`)].join("\n");
  }

  if (!release.releasable) return `${title}\n  ${color.dim("No releasable packages")}`;

  return [title, ...release.packages.map(renderPrediction)].join("\n");
}

function renderPrediction(pkg: StoneVersionPrediction): string {
  const colorFn = BUMP_COLORS[pkg.bump];
  return `  ${BUMP_EMOJI[pkg.bump]} ${color.cyan(pkg.name)}@${colorFn(pkg.newVersion)} ${color.dim(`(${pkg.bump})`)}`;
}
