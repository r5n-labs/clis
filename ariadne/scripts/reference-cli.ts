import { readFileSync } from "node:fs";
import { join } from "node:path";
import { checkout, inputFile, inputs, loadSource, plain, type Query, sourceRoot } from "./reference-kit";
import { told } from "./reference-memory-commands";

export const NO_NETWORK = join(import.meta.dir, "reference-network.ts");
type Context = {
  args: Record<string, unknown>;
  output: { result: <T>(data: T, render: (data: T) => string) => void };
  positionals: Record<string, string | string[] | undefined>;
};

type Command = { name: string; run?: unknown; subcommands: Command[] };
type Call = { args: Record<string, unknown>; command: string; json: boolean; operands: string[] };

const UNKNOWN_TO_ARI = /Unknown command: .*Run "ari --help" for usage/s;
const HINT_OF_A_CAUSE = /^● {4}.*\n/gm;
export const asksPerson = (word: string): boolean => word === "approve" || word.startsWith("--presence");

function versionOfTheSources(): string {
  return JSON.parse(readFileSync(join(sourceRoot, "../package.json"), "utf8")).version;
}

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
  const said = plain(`exit ${exitCode}\n${stdout}--- stderr\n${unframed(stderr.toString())}`);
  return said.replaceAll(versionOfTheSources(), "<version>");
}

async function words(): Promise<string> {
  const { defineCli } = await import(join(checkout, "packages/core/index.ts"));
  const { context, memory, note, verify } = (await loadSource("commands/memory/index.ts")).memoryCommands;
  const { approve, check, doctor, done, hook, install, next, propose, review, run, scope, task, uninstall, update } =
    await loadSource("commands/index.ts");
  const known = [
    ...[next, task, check, done, approve, propose, note],
    ...[context, memory, install, uninstall, doctor, update, verify, run, review, hook, scope],
  ];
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

async function groups(): Promise<string> {
  const { defineCli } = await import(join(checkout, "packages/core/index.ts"));
  const { agents } = await loadSource("commands/agents.ts");
  let call: Call | null = null;
  const noted = (command: Command, path: string): Command => ({
    ...command,
    run:
      command.run &&
      ((ctx: Context & { json: boolean }) => {
        const { args, operands } = given(ctx);
        call = { args, command: path, json: ctx.json, operands };
        ctx.output.result(null, () => "");
      }),
    subcommands: command.subcommands.map((below) => noted(below, `${path} ${below.name}`)),
  });
  const cli = defineCli({
    bin: "ari",
    commands: [noted(agents, "agents")],
    description: "x",
    name: "Ariadne",
    version: "0",
  });
  const lines: string[] = [];
  for (const asked of JSON.parse(inputFile(0)) as string[][]) {
    call = null;
    const { code, err, out } = await told(() => cli.run(asked));
    const answer = UNKNOWN_TO_ARI.test(err)
      ? "nothing of this build"
      : `exit ${code} ${subject(out, code)}${unframed(err)}`;
    lines.push(`${JSON.stringify(asked)} ${call === null ? answer : `runs ${JSON.stringify(call)}`}`);
  }
  return lines.join("\n");
}

function subject(out: string, code: number): string {
  if (code !== 0) return out;
  if (!out.startsWith("{")) return `text of ${out.split("\n")[0]}`;
  const { exitCodes, name, path } = JSON.parse(out) as Record<string, unknown>;
  return `document of ${path ?? name}${exitCodes === undefined ? "" : " and its commands"}`;
}

export function unframed(text: string): string {
  const own = text.replace(/^│\n/gm, "").replace(HINT_OF_A_CAUSE, "");
  const lines = own.replace(/^[▲■] {2}/gm, "error: ").replace(/^● {2}(?!caused by: )/gm, "hint: ");
  return lines.replace(/^● {2}/gm, "").replace(/^│ {2}/gm, "");
}

function given({ args, positionals }: Context): Pick<Call, "args" | "operands"> {
  const values = Object.entries(args).map(([name, value]) => [name, typeof value === "number" ? String(value) : value]);
  const operands = Object.values(positionals)
    .flat()
    .filter((word) => word !== undefined);
  return { args: Object.fromEntries(values), operands };
}

function answerWithWords(ctx: Context): void {
  ctx.output.result(given(ctx), (data) => JSON.stringify(data));
}

export const cliQueries: Record<string, Query> = { cli: () => ran(inputs), "cli-groups": groups, "cli-words": words };
