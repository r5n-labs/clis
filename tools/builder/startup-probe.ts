import { join } from "node:path";

const BYTES_PER_KB = 1024;
const BYTES_PER_MB = BYTES_PER_KB * BYTES_PER_KB;
const DECIMAL_RADIX = 10;
const STARTUP_REFERENCE = join(import.meta.dir, "startup-reference.ts");

export type ProbeSample = { referenceMs: number; rssMb: number; startupMs: number };
export type ProbeReport = { samples: ProbeSample[] } | { failure: { exitCode: number; stderr: string } };

type TimedRun = { elapsedMs: number; exitCode: number; maxRss: number; stderr: string; success: boolean };

function timedRun(command: string[]): TimedRun {
  const started = performance.now();
  const result = Bun.spawnSync(command, { stderr: "pipe", stdout: "pipe" });
  return {
    elapsedMs: performance.now() - started,
    exitCode: result.exitCode,
    maxRss: result.resourceUsage.maxRSS,
    stderr: result.stderr.toString(),
    success: result.success,
  };
}

export function probeStartup(main: string, count: number): ProbeReport {
  const samples: ProbeSample[] = [];
  for (let index = 0; index < count; index++) {
    const reference = timedRun([process.execPath, STARTUP_REFERENCE]);
    if (!reference.success) {
      throw new Error(
        `The startup reference ${STARTUP_REFERENCE} exited with ${reference.exitCode}\n${reference.stderr}`,
      );
    }
    const cli = timedRun([process.execPath, main, "--version"]);
    if (!cli.success) return { failure: { exitCode: cli.exitCode, stderr: cli.stderr } };
    samples.push({ referenceMs: reference.elapsedMs, rssMb: cli.maxRss / BYTES_PER_MB, startupMs: cli.elapsedMs });
  }
  return { samples };
}

if (import.meta.main) {
  const [main = "", count = ""] = Bun.argv.slice(2);
  console.log(JSON.stringify(probeStartup(main, Number.parseInt(count, DECIMAL_RADIX))));
}
