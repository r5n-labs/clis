import { join } from "node:path";
import { checkout, inputFile, inputs, loadSource, plain, type Query, sourceRoot } from "./reference-kit";
import { told } from "./reference-memory-commands";

export const NO_NETWORK = join(import.meta.dir, "reference-network.ts");
type Context = {
  args: Record<string, unknown>;
  output: { result: <T>(data: T, render: (data: T) => string) => void };
  positionals: Record<string, string | string[] | undefined>;
};

const HINT_OF_A_CAUSE = /^● {4}.*\n/gm;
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

async function words(): Promise<string> {
  const { defineCli } = await import(join(checkout, "packages/core/index.ts"));
  const { context, memory, note, verify } = (await loadSource("commands/memory/index.ts")).memoryCommands;
  const { approve, check, done, next, propose, scope, task } = await loadSource("commands/index.ts");
  const known = [note, context, memory, verify, next, task, check, done, approve, propose, scope];
  const commands = known.map((command) => ({ ...command, run: answerWithWords }));
  const cli = defineCli({ bin: "ari", commands, description: "x", name: "Ariadne", version: "0" });
  const lines: string[] = [];
  for (const asked of JSON.parse(inputFile(0)) as string[][]) {
    const { code, err, out } = await told(() => cli.run(asked));
    const isHelp = out.startsWith("Ariadne v0") || out.includes('"exitCodes"');
    const answer = err.includes("Unknown command: ")
      ? "nothing of this build"
      : `exit ${code} ${isHelp ? "the help" : out}${unframed(err)}`;
    lines.push(`${JSON.stringify(asked)} ${answer}`);
  }
  return lines.join("\n");
}

export function unframed(text: string): string {
  const own = text.replace(/^│\n/gm, "").replace(HINT_OF_A_CAUSE, "");
  const lines = own.replace(/^▲ {2}/gm, "error: ").replace(/^● {2}(?!caused by: )/gm, "hint: ");
  return lines.replace(/^● {2}/gm, "").replace(/^│ {2}/gm, "");
}

function answerWithWords(ctx: Context): void {
  const { args, positionals } = ctx;
  const given = Object.entries(args).map(([name, value]) => [name, typeof value === "number" ? String(value) : value]);
  const operands = Object.values(positionals)
    .flat()
    .filter((word) => word !== undefined);
  ctx.output.result({ args: Object.fromEntries(given), operands }, (data) => JSON.stringify(data));
}

export const cliQueries: Record<string, Query> = { cli: () => ran(inputs), "cli-words": words };
