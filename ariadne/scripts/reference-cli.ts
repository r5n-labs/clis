import { join } from "node:path";
import { inputs, plain, type Query, sourceRoot } from "./reference-kit";

const NO_NETWORK = join(import.meta.dir, "reference-network.ts");
const asksPerson = (word: string): boolean => word === "approve" || word.startsWith("--presence");

function ran(args: string[]): string {
  if (args.some(asksPerson)) throw new Error(`A query must not start 'ari ${args.join(" ")}', which can open a dialog`);
  const { exitCode, stderr, stdout } = Bun.spawnSync([
    "bun",
    "--no-env-file",
    "--preload",
    NO_NETWORK,
    join(sourceRoot, "cli.ts"),
    ...args,
  ]);
  return plain(`exit ${exitCode}\n${stdout}--- stderr\n${stderr}`);
}

export const cliQueries: Record<string, Query> = { cli: () => ran(inputs) };
