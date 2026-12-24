const BYTES_PER_KB = 1024;
const BYTES_PER_MB = BYTES_PER_KB * BYTES_PER_KB;
const DECIMAL_RADIX = 10;

export type ProbeSample = { rssMb: number; startupMs: number };
export type ProbeReport = { samples: ProbeSample[] } | { failure: { exit: string; stderr: string } };
export type ProcessExit = { exitCode: number | null; signalCode?: NodeJS.Signals | number };

export function describeExit({ exitCode, signalCode }: ProcessExit): string {
  if (exitCode !== null) return `exited with ${exitCode}`;
  return `was ended by ${signalCode ?? "an unknown signal"}`;
}

export function probeStartup(main: string, count: number): ProbeReport {
  const samples: ProbeSample[] = [];
  for (let index = 0; index < count; index++) {
    const started = performance.now();
    const result = Bun.spawnSync([process.execPath, main, "--version"], { stderr: "pipe", stdout: "pipe" });
    const startupMs = performance.now() - started;
    if (!result.success) return { failure: { exit: describeExit(result), stderr: result.stderr.toString() } };
    samples.push({ rssMb: result.resourceUsage.maxRSS / BYTES_PER_MB, startupMs });
  }
  return { samples };
}

if (import.meta.main) {
  const [main = "", count = ""] = Bun.argv.slice(2);
  console.log(JSON.stringify(probeStartup(main, Number.parseInt(count, DECIMAL_RADIX))));
}
