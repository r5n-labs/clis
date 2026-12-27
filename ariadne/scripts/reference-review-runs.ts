import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { requireOwnHome } from "./own-home";
import { NO_NETWORK, unframed } from "./reference-cli";
import type { Act } from "./reference-guard";
import { NO_UPDATE_CHECK } from "./reference-hook-events";
import { inputFile, inputs, loadSource, type Query, sourceRoot } from "./reference-kit";
import { lineShown } from "./reference-run";

type Json = Record<string, unknown>;
type Rendered = [document: string, text: string];
type Streams = { err: string; out: string };

const COMMON_DIRECTORY = ".git";
const DURATION = /("durationMs":) *\d+/g;
const TOLD_MEANWHILE = /^│\n● {2}(argus \(mode run\) may send .*\n)/gm;

/** The streams of `ari review` with what it tells meanwhile as a plain line on standard error. */
export function besideTheAnswer({ err, out }: Streams): Streams {
  const told = [...`${out}${err}`.matchAll(TOLD_MEANWHILE)].map(([, line]) => line);
  return { err: `${told.join("")}${err.replace(TOLD_MEANWHILE, "")}`, out: out.replace(TOLD_MEANWHILE, "") };
}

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

export const reviewProgramQueries: Record<string, Query> = {
  "review-program": () => {
    const [, root = ""] = inputs;
    const home = process.cwd();
    const env = { ...process.env, ...NO_UPDATE_CHECK, HOME: dirname(root) };
    requireOwnHome(home, env);
    const program = ["bun", "--no-env-file", "--preload", NO_NETWORK, join(sourceRoot, "cli.ts")];
    const scripts = JSON.parse(inputFile(0)) as string[];
    const told = scripts.map((script) => {
      const ran = Bun.spawnSync(["sh", "-c", script, ...program], { cwd: root, env });
      const { err, out } = besideTheAnswer({ err: ran.stderr.toString(), out: ran.stdout.toString() });
      return `exit ${ran.exitCode}\n${out}--- stderr\n${unframed(err)}`;
    });
    const places = [root, dirname(root), home];
    const marks = ["<root>", "<beside>", "<home>"];
    const timeless = told.join("\n").replaceAll(DURATION, (_, mark: string) => `${mark}0`);
    return places.reduce((text, place, at) => text.replaceAll(place, marks[at] ?? ""), timeless);
  },
};
