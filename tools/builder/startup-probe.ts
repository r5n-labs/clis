import { join } from "node:path";

const BYTES_PER_KB = 1024;
const BYTES_PER_MB = BYTES_PER_KB * BYTES_PER_KB;
const DECIMAL_RADIX = 10;
const STARTUP_REFERENCE = join(import.meta.dir, "startup-reference.js");

export type ProbeSample = { referenceMs: number; rssMb: number; startupMs: number };
export type ProbeReport = { samples: ProbeSample[] } | { failure: { command: string; exit: string; stderr: string } };
export type ProcessExit = { exitCode: number | null; signalCode?: NodeJS.Signals | number };

type TimedRun = { elapsedMs: number; exit: string; maxRss: number; stderr: string; success: boolean };

export function describeExit({ exitCode, signalCode }: ProcessExit): string {
  if (exitCode !== null) return `exited with ${exitCode}`;
  return `was ended by ${signalCode ?? "an unknown signal"}`;
}

function timedRun(command: string[]): TimedRun {
  const started = performance.now();
  const result = Bun.spawnSync(command, { stderr: "pipe", stdout: "pipe" });
  return {
    elapsedMs: performance.now() - started,
    exit: describeExit(result),
    maxRss: result.resourceUsage.maxRSS,
    stderr: result.stderr.toString(),
    success: result.success,
  };
}

function failure(command: string, { exit, stderr }: TimedRun): ProbeReport {
  return { failure: { command, exit, stderr } };
}

export function probeStartup(main: string, count: number): ProbeReport {
  const samples: ProbeSample[] = [];
  for (let index = 0; index < count; index++) {
    const reference = timedRun([process.execPath, STARTUP_REFERENCE]);
    if (!reference.success) return failure(`bun ${STARTUP_REFERENCE}`, reference);
    const cli = timedRun([process.execPath, main, "--version"]);
    if (!cli.success) return failure(`bun ${main} --version`, cli);
    samples.push({ referenceMs: reference.elapsedMs, rssMb: cli.maxRss / BYTES_PER_MB, startupMs: cli.elapsedMs });
  }
  return { samples };
}

if (import.meta.main) {
  const [main = "", count = ""] = Bun.argv.slice(2);
  console.log(JSON.stringify(probeStartup(main, Number.parseInt(count, DECIMAL_RADIX))));
}
