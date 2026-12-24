import { join, resolve } from "node:path";
import { array, number, object, string } from "banditypes";
import { describeExit, type ProbeReport, type ProbeSample } from "./startup-probe";
import { deferredStartupDirectory, queueStartupCheck } from "./startup-queue";

const BYTES_PER_KB = 1024;
const STARTUP_SAMPLES = 7;
const STARTUP_ROUNDS = 5;
const STARTUP_ROUND_PAUSE_MS = 1000;
const STARTUP_PRECISION = 1;
const STARTUP_PROBE = join(import.meta.dir, "startup-probe.ts");
const LINUX_SHARED_LIBRARY_AND_PAGE_CACHE_RSS_MB = 12;
export const REFERENCE_BUN_STARTUP_MS = 10;
const MAX_HOST_SCALE = 2;
export const MINIMUM_BUN_VERSION = "1.4.5";
export const CLI_SHEBANG = "#!/usr/bin/env -S bun --env-file=/dev/null --no-env-file --config=/dev/null";

interface BuilderOptions {
  entrypoints: string[];
  maxRssMb?: number;
  maxSize?: number;
  maxStartupMs?: number;
}

type StartupMeasurement = ProbeSample & { samples: number };

const probeSampleSchema = object({ referenceMs: number(), rssMb: number(), startupMs: number() });
const probeReportSchema = object({ samples: array(probeSampleSchema) }).or(
  object({ failure: object({ command: string(), exit: string(), stderr: string() }) }),
);

function cliBanner(banner: string | undefined): string {
  if (!banner) return CLI_SHEBANG;
  const [firstLine = "", ...rest] = banner.split("\n");
  return firstLine.startsWith("#!") ? [CLI_SHEBANG, ...rest].join("\n") : `${CLI_SHEBANG}\n${banner}`;
}

function sampleStartup(main: string, cwd: string | undefined): ProbeSample[] {
  const probe = Bun.spawnSync([process.execPath, STARTUP_PROBE, main, String(STARTUP_SAMPLES)], {
    cwd,
    stderr: "pipe",
    stdout: "pipe",
  });
  if (!probe.success) {
    throw new Error(
      `Startup check failed: the startup probe for ${main} ${describeExit(probe)}\n${probe.stderr.toString()}`,
    );
  }
  const report = probeReport(probe.stdout.toString(), main);
  if ("failure" in report) {
    const { command, exit, stderr } = report.failure;
    throw new Error(`Startup check failed: ${command} ${exit}\n${stderr}`);
  }
  return report.samples;
}

function probeReport(output: string, main: string): ProbeReport {
  try {
    return probeReportSchema(JSON.parse(output));
  } catch (cause) {
    throw new Error(`Startup check failed: the startup probe for ${main} printed an unreadable report: ${output}`, {
      cause,
    });
  }
}

function bestOf(samples: ProbeSample[]): StartupMeasurement {
  return {
    referenceMs: Math.min(...samples.map((sample) => sample.referenceMs)),
    rssMb: Math.min(...samples.map((sample) => sample.rssMb)),
    samples: samples.length,
    startupMs: Math.min(...samples.map((sample) => sample.startupMs)),
  };
}

function overTimeBudget({ referenceMs, startupMs }: StartupMeasurement, maxStartupMs: number | undefined): boolean {
  const budgetMs = startupTimeBudgetMs(maxStartupMs, referenceMs);
  return budgetMs !== undefined && startupMs > budgetMs;
}

async function measureStartup(
  main: string,
  maxStartupMs: number | undefined,
  cwd: string | undefined,
): Promise<StartupMeasurement> {
  const samples = sampleStartup(main, cwd);
  for (let round = 1; round < STARTUP_ROUNDS && overTimeBudget(bestOf(samples), maxStartupMs); round++) {
    await Bun.sleep(STARTUP_ROUND_PAUSE_MS);
    samples.push(...sampleStartup(main, cwd));
  }
  return bestOf(samples);
}

export function startupTimeBudgetMs(maxStartupMs: number | undefined, referenceMs: number): number | undefined {
  if (maxStartupMs === undefined) return undefined;
  return maxStartupMs * Math.min(MAX_HOST_SCALE, Math.max(1, referenceMs / REFERENCE_BUN_STARTUP_MS));
}

export function startupRssBudgetMb(
  maxRssMb: number | undefined,
  platform: NodeJS.Platform = process.platform,
): number | undefined {
  if (maxRssMb === undefined) return undefined;
  return platform === "linux" ? maxRssMb + LINUX_SHARED_LIBRARY_AND_PAGE_CACHE_RSS_MB : maxRssMb;
}

export async function enforceStartupBudgets(
  packageName: string,
  main: string,
  { maxRssMb, maxStartupMs }: Pick<BuilderOptions, "maxRssMb" | "maxStartupMs">,
  cwd?: string,
): Promise<void> {
  const { referenceMs, rssMb, samples, startupMs } = await measureStartup(main, maxStartupMs, cwd);
  const timeBudgetMs = startupTimeBudgetMs(maxStartupMs, referenceMs);
  const rssBudgetMb = startupRssBudgetMb(maxRssMb);
  const startup = startupMs.toFixed(STARTUP_PRECISION);
  const reference = referenceMs.toFixed(STARTUP_PRECISION);
  const rss = rssMb.toFixed(STARTUP_PRECISION);
  const budget = timeBudgetMs === undefined ? "" : `, budget ${timeBudgetMs.toFixed(STARTUP_PRECISION)} ms`;
  console.info(
    `   ⏱️  ${packageName} --version: ${startup} ms, ${rss} MB peak RSS (best of ${samples}; Bun alone ${reference} ms${budget})`,
  );

  const hostBudget = `${maxStartupMs} ms where Bun starts in ${REFERENCE_BUN_STARTUP_MS} ms; Bun started in ${reference} ms here`;
  const failures = [
    timeBudgetMs !== undefined && startupMs > timeBudgetMs
      ? `startup ${startup} ms > ${timeBudgetMs.toFixed(STARTUP_PRECISION)} ms (${hostBudget})`
      : undefined,
    rssBudgetMb !== undefined && rssMb > rssBudgetMb ? `peak RSS ${rss} MB > ${rssBudgetMb} MB` : undefined,
  ].filter((failure) => failure !== undefined);
  if (failures.length > 0) {
    throw new Error(`❌ ${packageName} exceeds startup budget: ${failures.join(", ")}`);
  }
}

export async function bunPackageBuilder({
  maxRssMb,
  maxSize,
  maxStartupMs,
  type,
  entrypoints,
  ...options
}: BuilderOptions & Partial<Parameters<typeof Bun.build>[0]> & { type?: "cli" }): Promise<boolean> {
  if (!Bun.semver.satisfies(Bun.version, `>=${MINIMUM_BUN_VERSION}`)) {
    throw new Error(
      `Build needs Bun ${MINIMUM_BUN_VERSION} or newer, including \`bun check\`; running ${Bun.version}. Aborting build.`,
    );
  }

  const hasStartupBudget = maxStartupMs !== undefined || maxRssMb !== undefined;
  if (hasStartupBudget && type !== "cli") {
    throw new Error('Startup budgets need type: "cli" so the build has an executable to measure');
  }

  try {
    await Bun.$`bun check`;
  } catch (cause) {
    throw new Error("Type check failed. Aborting build.", { cause });
  }

  const pkgJson = (await Bun.file("package.json").json()) as { main: string; name: string };

  if (entrypoints.length === 0) {
    throw new Error("No entrypoints provided for build");
  }

  const packageName = pkgJson.name || "unknown-package";

  const build = await Bun.build({
    entrypoints,
    minify: true,
    outdir: "./dist",
    packages: "bundle",
    sourcemap: "none",
    throw: false,
    ...options,
    banner: type === "cli" ? cliBanner(options.banner) : options.banner,
  });

  if (!build.success) {
    const errorMessage = `Build failed for ${packageName}\n${build.logs.join("\n")}`;
    throw new Error(errorMessage);
  }

  if (!build.outputs || build.outputs.length === 0) {
    throw new Error(`No outputs generated for ${packageName}`);
  }

  const totalSize = build.outputs.reduce((sum, output) => sum + (output.size || 0), 0);
  const sizeInKB = (totalSize / BYTES_PER_KB).toFixed(2);

  if (maxSize) {
    const actualKB = totalSize / BYTES_PER_KB;

    if (actualKB > maxSize) {
      const overBy = (actualKB - maxSize).toFixed(2);
      throw new Error(`❌ ${packageName} exceeds size budget: ${sizeInKB}KB > ${maxSize}KB (over by ${overBy}KB)`);
    }
  }

  console.info(
    `✅ ${packageName} build successful (${sizeInKB} KB, ${build.outputs.length} file${build.outputs.length > 1 ? "s" : ""})`,
  );

  if (process.platform !== "win32" && type === "cli") {
    await Bun.$`chmod +x ./${pkgJson.main}`.quiet();
  }

  if (hasStartupBudget) {
    const queue = deferredStartupDirectory();
    if (queue === undefined) {
      await enforceStartupBudgets(packageName, pkgJson.main, { maxRssMb, maxStartupMs });
    } else {
      const directory = process.cwd();
      queueStartupCheck(queue, { directory, main: resolve(pkgJson.main), maxRssMb, maxStartupMs, packageName });
      console.info(`   ⏱️  ${packageName} --version: timed once every package has built`);
    }
  }

  return true;
}
