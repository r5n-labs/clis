import { input, inputLines, loadSource, plain, type Query } from "./reference-kit";

type Outcome = { command: string; durationMs: number; exitCode: number | null; timedOut: boolean };

const runner = () => loadSource("services/runner.ts");

const bytesOf = (hex: string) => new Uint8Array(Buffer.from(hex, "hex"));

export const processQueries: Record<string, Query> = {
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
};
