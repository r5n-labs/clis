import { dirname, join, resolve } from "node:path";
import { requireInside, requireOwnHome } from "./own-home";
import { asksPerson, NO_NETWORK, unframed } from "./reference-cli";
import { inputFile, inputs, type Query, sourceRoot } from "./reference-kit";

type Call = [line: string, input: string, place: string];

const WITH_INPUT = 'f=$1; shift; [ "$f" = closed ] && exec "$0" "$@" <&-; exec "$0" "$@" <"$f"';
const PASSING: [RegExp, string][] = [
  [/[0-9a-f]{64}/g, "<hash>"],
  [/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z/g, "<time>"],
  [/\d{8}T\d{9}Z/g, "<moment>"],
  [/\d{4}-\d\d-\d\d/g, "<day>"],
];
const withoutMarks = (text: string): string => text.replace(/^│\n/gm, "").replace(/^[▲●] {2}/gm, "");

function transcript(root: string, [line, input, place]: Call): string {
  const words = line.split(" ").map((word) => word.replaceAll("~", " "));
  if (words.some(asksPerson)) throw new Error(`A query must not start 'ari ${line}', which can open a dialog`);
  const cwd = resolve(root, place);
  requireInside(process.cwd(), cwd);
  const file = input === "closed" || input.startsWith("/") ? input : join(dirname(root), input);
  const program = ["bun", file, "--no-env-file", "--preload", NO_NETWORK, join(sourceRoot, "cli.ts")];
  const { exitCode, stderr, stdout } = Bun.spawnSync(["sh", "-c", WITH_INPUT, ...program, ...words], { cwd });
  const said = exitCode === 0 ? withoutMarks(stderr.toString()) : unframed(stderr.toString());
  return `$ ari ${line} <${input}\nexit ${exitCode}\n${stdout}--- stderr\n${said}`;
}

export const programQueries: Record<string, Query> = {
  program: () => {
    const root = inputs[1] ?? "";
    requireOwnHome(process.cwd());
    const calls = JSON.parse(inputFile(0)) as Call[];
    const told = calls.map((call) => transcript(root, call)).join("\n");
    const placed = told.replaceAll(root, "<root>").replaceAll(dirname(root), "<home>");
    return PASSING.reduce((text, [part, mark]) => text.replace(part, mark), placed);
  },
};
