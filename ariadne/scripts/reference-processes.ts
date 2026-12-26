import { mkdirSync, readdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { input, inputLines, loadSource, plain, type Query } from "./reference-kit";

type Outcome = { command: string; durationMs: number; exitCode: number | null; timedOut: boolean };

const runner = () => loadSource("services/runner.ts");

const OWNER = 99_999_999;
const IDENTITY = /^\d+ (?:\d+ |.*\| )/;

async function takenNow(path: string): Promise<string> {
  const { withLockNow } = await loadSource("services/record-lock.ts");
  const refusals = { held: () => new Error("held"), unusable: (cause: string) => new Error(`unusable: ${cause}`) };
  try {
    return await withLockNow(path, async () => readFileSync(path, "utf8"), refusals);
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    return error.message;
  }
}

const bytesOf = (hex: string) => new Uint8Array(Buffer.from(hex, "hex"));

async function identities(): Promise<string> {
  const [pids, groups] = input(0) as [number[], [number, number][]];
  const { groupState, ownerAlive, processAlive, stableStartToken, startToken } =
    await loadSource("services/process-identity.ts");
  const { processSpace } = await loadSource("services/process-space.ts");
  const lines = [`space ${processSpace()}`];
  for (const pid of pids) {
    const start = startToken(pid);
    const owners = [start, "x", null].map((recorded) => ownerAlive({ pid, start: recorded }));
    lines.push(`${pid} ${start} | ${stableStartToken(pid)} | ${processAlive(pid)} ${owners.join(" ")}`);
  }
  for (const [pid, pgid] of groups) {
    const starts = { none: null, other: "x", own: startToken(pid) };
    for (const recorded of ["own", "other", "none"] as const) {
      lines.push(`${pid} ${pgid} ${recorded} ${groupState({ pgid, pid, start: starts[recorded] })}`);
    }
  }
  return lines.join("\n");
}

const stateOf = (line: string): string => line.replace(IDENTITY, "");

export const processQueries: Record<string, Query> = {
  "command-verdicts": async () => {
    const { commandFailed, commandKilled, commandPassed, commandUnrunnable } = await runner();
    const verdicts = [commandPassed, commandFailed, commandKilled, commandUnrunnable];
    const outcomes = input(0) as [number | null, boolean][];
    return outcomes
      .map(([exitCode, timedOut]) => verdicts.map((verdict) => verdict({ exitCode, timedOut })).join(" "))
      .join("\n");
  },
  commands: async () => {
    const { commandFailed, commandKilled, commandPassed, commandUnrunnable, runCommand } = await runner();
    const lines: string[] = [];
    for (const [command, timeoutSeconds] of input(0) as [string, number][]) {
      const { durationMs, ...outcome }: Outcome = await runCommand(command, { cwd: process.cwd(), timeoutSeconds });
      const says = [commandPassed, commandFailed, commandKilled, commandUnrunnable].map((ask) => ask(outcome));
      lines.push(`${JSON.stringify(outcome)} ${says.join(" ")} ${Number.isInteger(durationMs)}`);
    }
    return plain(lines.join("\n"));
  },
  "output-tails": async () => {
    const { linesTail } = await runner();
    return inputLines(([hex, count]: [string, number]) => {
      const bytes = bytesOf(hex);
      return JSON.stringify([new TextDecoder().decode(bytes), linesTail(bytes, count)]);
    });
  },
  identities,
  "identity-states": async () => {
    const { PROCESS_SPACE_PREFIX } = await loadSource("services/process-space.ts");
    const states = (await identities()).split("\n").slice(1).map(stateOf);
    return [JSON.stringify(PROCESS_SPACE_PREFIX), ...states].join("\n");
  },
  "lock-failures": async () => {
    const lines: string[] = [];
    for (const place of input(0) as string[]) {
      const said = await takenNow(join(process.cwd(), place));
      lines.push(said.startsWith(`${process.pid}`) ? "taken" : said);
    }
    return plain(lines.join("\n"));
  },
  "lock-files": async () => {
    const [files, orphans] = input(0) as [[string, number][], string[]];
    const lines: string[] = [];
    for (const [index, [content, age]] of files.entries()) {
      const place = join(process.cwd(), `typescript-${index}`);
      const lock = join(place, "task.lock");
      mkdirSync(place);
      for (const name of orphans) writeFileSync(join(place, name), String(OWNER));
      writeFileSync(lock, content);
      utimesSync(lock, new Date(), new Date(Date.now() - age));
      const said = await takenNow(lock);
      const own = said.split("\n")[0] === String(process.pid);
      lines.push(`${own ? "taken" : said} ${JSON.stringify(readdirSync(place).sort())}`);
    }
    return lines.join("\n");
  },
};
