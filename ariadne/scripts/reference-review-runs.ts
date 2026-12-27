import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Act } from "./reference-guard";
import { loadSource } from "./reference-kit";
import { lineShown } from "./reference-run";

type Json = Record<string, unknown>;
type Rendered = [document: string, text: string];

const COMMON_DIRECTORY = ".git";

async function quietly<T>(root: string, run: () => Promise<T>): Promise<T> {
  const home = process.cwd();
  const write = process.stdout.write;
  process.chdir(root);
  process.stdout.write = () => true;
  try {
    return await run();
  } finally {
    process.stdout.write = write;
    process.chdir(home);
  }
}

export async function reviewActs(root: string): Promise<Record<string, Act>> {
  const { reviewTask } = await loadSource("services/review/command.ts");
  const { pathsUnder } = await loadSource("services/run-queue/paths.ts");
  const { readLines, turnsFile } = await loadSource("services/run-ledger/turns.ts");
  return {
    read: (path) => readFileSync(join(root, path), "utf8"),
    review: async (args: Json) => {
      const { review } = await loadSource("commands/review.ts");
      const printed: Rendered[] = [];
      const result = (data: unknown, render: (data: unknown) => string) =>
        printed.push([JSON.stringify(data), render(data)]);
      const run = () => review.run({ args, output: { result } });
      const code = await quietly(root, run);
      return [code ?? 0, ...printed.map(([, text]) => text)];
    },
    reviewTask: async (options: Json) => {
      const told: string[] = [];
      const report = await reviewTask(root, { ...options, notify: (message: string) => told.push(message) });
      return [JSON.stringify(report), told];
    },
    turns: async (run) => {
      const lines = readLines(turnsFile(pathsUnder(join(root, COMMON_DIRECTORY), root), run));
      return lines.map(await lineShown());
    },
    vars: (given: Record<string, string>) => {
      for (const [name, value] of Object.entries(given)) process.env[name] = value.replaceAll("<root>", root);
    },
  };
}
