const BYTES_PER_KB = 1024;
const BYTES_PER_MB = BYTES_PER_KB * BYTES_PER_KB;
const DECIMAL_RADIX = 10;

export type ProbeSample = { rssMb: number; startupMs: number };
export type ProbeReport = { samples: ProbeSample[] } | { failure: { exitCode: number; stderr: string } };

export function probeStartup(main: string, count: number): ProbeReport {
  const samples: ProbeSample[] = [];
  for (let index = 0; index < count; index++) {
    const started = performance.now();
    const result = Bun.spawnSync([process.execPath, main, "--version"], { stderr: "pipe", stdout: "pipe" });
    const startupMs = performance.now() - started;
    if (!result.success) return { failure: { exitCode: result.exitCode, stderr: result.stderr.toString() } };
    samples.push({ rssMb: result.resourceUsage.maxRSS / BYTES_PER_MB, startupMs });
  }
  return { samples };
}

if (import.meta.main) {
  const [main = "", count = ""] = Bun.argv.slice(2);
  console.log(JSON.stringify(probeStartup(main, Number.parseInt(count, DECIMAL_RADIX))));
}
