const SIZE_BUDGETS_KB = { l: 500, m: 200, s: 100, xl: 1000, xs: 50 };
const BYTES_PER_KB = 1024;
const BYTES_PER_MB = BYTES_PER_KB * BYTES_PER_KB;
const STARTUP_SAMPLES = 5;
const STARTUP_ROUNDS = 5;
const STARTUP_ROUND_PAUSE_MS = 1000;
const STARTUP_PRECISION = 1;
export const MINIMUM_BUN_VERSION = "1.4.5";
export const CLI_SHEBANG = "#!/usr/bin/env -S bun --no-env-file --config=/dev/null";

type SizeBudget = keyof typeof SIZE_BUDGETS_KB | number;

interface BuilderOptions {
  entrypoints: string[];
  maxRssMb?: number;
  maxSize?: SizeBudget;
  maxStartupMs?: number;
  name?: string;
  packages?: "bundle" | "external";
}

type StartupSample = { rssMb: number; startupMs: number };
type StartupMeasurement = StartupSample & { samples: number };

function cliBanner(banner: string | undefined): string {
  if (!banner) return CLI_SHEBANG;
  const [firstLine = "", ...rest] = banner.split("\n");
  return firstLine.startsWith("#!") ? [CLI_SHEBANG, ...rest].join("\n") : `${CLI_SHEBANG}\n${banner}`;
}

function sampleStartup(main: string): StartupSample[] {
  return Array.from({ length: STARTUP_SAMPLES }, () => {
    const started = performance.now();
    const result = Bun.spawnSync([process.execPath, main, "--version"], { stderr: "pipe", stdout: "pipe" });
    const startupMs = performance.now() - started;
    if (!result.success) {
      throw new Error(
        `Startup check failed: bun ${main} --version exited with ${result.exitCode}\n${result.stderr.toString()}`,
      );
    }
    return { rssMb: result.resourceUsage.maxRSS / BYTES_PER_MB, startupMs };
  });
}

function bestOf(samples: StartupSample[]): StartupMeasurement {
  return {
    rssMb: Math.min(...samples.map((sample) => sample.rssMb)),
    samples: samples.length,
    startupMs: Math.min(...samples.map((sample) => sample.startupMs)),
  };
}

async function measureStartup(main: string, maxStartupMs = Number.POSITIVE_INFINITY): Promise<StartupMeasurement> {
  const samples = sampleStartup(main);
  for (let round = 1; round < STARTUP_ROUNDS && bestOf(samples).startupMs > maxStartupMs; round++) {
    await Bun.sleep(STARTUP_ROUND_PAUSE_MS);
    samples.push(...sampleStartup(main));
  }
  return bestOf(samples);
}

async function enforceStartupBudgets(
  packageName: string,
  main: string,
  { maxRssMb, maxStartupMs }: Pick<BuilderOptions, "maxRssMb" | "maxStartupMs">,
): Promise<void> {
  const { rssMb, samples, startupMs } = await measureStartup(main, maxStartupMs);
  const startup = startupMs.toFixed(STARTUP_PRECISION);
  const rss = rssMb.toFixed(STARTUP_PRECISION);
  console.info(`   ⏱️  ${packageName} --version: ${startup} ms, ${rss} MB peak RSS (best of ${samples})`);

  const failures = [
    maxStartupMs !== undefined && startupMs > maxStartupMs ? `startup ${startup} ms > ${maxStartupMs} ms` : undefined,
    maxRssMb !== undefined && rssMb > maxRssMb ? `peak RSS ${rss} MB > ${maxRssMb} MB` : undefined,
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
  packages = "external",
  entrypoints,
  ...options
}: BuilderOptions & Partial<Parameters<typeof Bun.build>[0]> & { type?: "cli" }): Promise<boolean> {
  // The repository requires Bun ^1.4.5. `bun check`, Bun's built-in type checker, first shipped in 1.4.3.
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
    packages,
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
    const budgetKB = typeof maxSize === "number" ? maxSize : SIZE_BUDGETS_KB[maxSize];
    const actualKB = totalSize / BYTES_PER_KB;

    if (actualKB > budgetKB) {
      const overBy = (actualKB - budgetKB).toFixed(2);
      throw new Error(`❌ ${packageName} exceeds size budget: ${sizeInKB}KB > ${budgetKB}KB (over by ${overBy}KB)`);
    }
  }

  console.info(
    `✅ ${packageName} build successful (${sizeInKB} KB, ${build.outputs.length} file${build.outputs.length > 1 ? "s" : ""})`,
  );

  if (process.platform !== "win32" && type === "cli") {
    await Bun.$`chmod +x ./${pkgJson.main}`.quiet();
  }

  if (hasStartupBudget) {
    await enforceStartupBudgets(packageName, pkgJson.main, { maxRssMb, maxStartupMs });
  }

  return true;
}
