import fs from "node:fs";
import { userInfo } from "node:os";
import { join } from "node:path";
import {
  CLI_ENTRY,
  type CliRun,
  guardedPath,
  here,
  input,
  plain,
  type Query,
  runCli,
  serveFiles,
  takeText,
} from "./reference-kit";
import { endGroup, fleet, pidOf, preparations, recordedStates, type Step, sentTexts } from "./reference-supervisor";

type Course = { exact?: boolean; platform?: string; steps: Step[]; unordered?: boolean; watch?: boolean };

const RUN = "run";
const SHOW = "show";
const ACCOUNT = "fixture-account";
const SPINNING = "...";
const RUNNERS = "runners";
const END_OF_OPTIONS = "--";
const CALLS = ["requests", "curl.calls", "config.calls", "service.calls"];
const COLOUR = new RegExp(`${String.fromCharCode(27)}\\[[0-9;?]*[A-Za-z]`, "g");
const FRAMED = /^[│◇●▲■◆◒└├╭╰] {2}/;
const FRAME_ONLY = /^[│◇●▲■◆◒└├╭╰╮╯─\s]*$/;
const BOX_END = /\s*(?:[│╮╯]|─+[╮╯])$/;
const SPACES = / {2,}/g;
const WEBHOOK = /\/webhooks\/[^\s?]+/g;
const VERSION: string = JSON.parse(fs.readFileSync(join(CLI_ENTRY, "../../package.json"), "utf8")).version;
const PROGRAMS = [
  `<string>${process.execPath}</string>\n    <string>${CLI_ENTRY}</string>`,
  `<string>${process.execPath}</string>\\n    <string>${CLI_ENTRY}</string>`,
  `"${process.execPath}" "${CLI_ENTRY}"`,
  `\\"${process.execPath}\\" \\"${CLI_ENTRY}\\"`,
];
const VARYING: [RegExp, string][] = [
  [/^.*caused by: .*(?:banditype|JSON Parse error).*\n/gm, ""],
  [/\[\s+".*(?:banditype|JSON Parse error).*"\s+\]/g, "[]"],
  [/JSON Parse error: [^"\n]*/g, "not valid JSON"],
  [/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z/g, "<time>"],
  [/(pid"?:? )\d+/g, "$1<n>"],
  [/("durationMs": )\d+/g, "$1<n>"],
  [/\d+ ms\b/g, "<n> ms"],
  [/http:\/\/127\.0\.0\.1:\d+/g, "<api>"],
  [/"os":( ?)"(?:osx|linux)"/g, '"os":$1"<os>"'],
  [/gui\/\d+/g, "gui/<uid>"],
];

const unframed = (line: string) =>
  FRAME_ONLY.test(line)
    ? ""
    : (FRAMED.test(line) ? line.replace(FRAMED, "").replace(BOX_END, "") : line).trim().replaceAll(SPACES, " ");

function shown(text: string, exact: boolean): string {
  const known = PROGRAMS.reduce((left, program) => left.replaceAll(program, "<program>"), text);
  const lasting = VARYING.reduce(
    (left, [pattern, name]) => left.replaceAll(pattern, name),
    plain(known.replaceAll(guardedPath(), "<path>").replaceAll(userInfo().username, ACCOUNT)).replaceAll(
      VERSION,
      "<version>",
    ),
  );
  if (exact || isDocument(lasting)) return lasting;
  const lines = lasting.replaceAll(COLOUR, "").split("\n").map(unframed);
  const isLeftOver = (line: string, index: number) => lines[index - 1] === `${line}${SPINNING}`;
  return lines.filter((line, index) => line !== "" && !isLeftOver(line, index)).join("\n");
}

const sorted = (text: string) => text.split("\n").sort().join("\n");
const isDocument = (text: string) => text.startsWith("{");

const modeOf = (path: string) => (fs.statSync(path).mode % 0o1000).toString(8);

function contents(path: string): string {
  const file = join(here(), path);
  if (!fs.existsSync(file)) return "nothing";
  if (fs.statSync(file).isDirectory())
    return fs
      .readdirSync(file)
      .sort()
      .map((name) => `${name} ${modeOf(join(file, name))}`)
      .join("\n");
  const text = fs.readFileSync(file, "utf8");
  return shown(isDocument(text) ? JSON.stringify(JSON.parse(text)) : text, true);
}

function described(args: string[], { exitCode, stderr, stdout }: CliRun, exact: boolean): string[] {
  const streams = [stdout, stderr].map((text, index) => [["out:", "err:"][index] ?? "", shown(text, exact)]);
  return [`$ hydra ${args.join(" ")}`, `exit ${exitCode}`, ...streams.filter(([, text]) => text !== "").flat()];
}

export const cliQueries: Record<string, Query> = {
  "cli-course": async () => {
    const { exact = false, platform, steps, unordered = false, watch = false } = input(0) as Course;
    const arranged = (text: string) => (unordered && !isDocument(text) ? sorted(text) : text);
    const statesOf = (text: string) => (unordered ? text.split(", ").sort().join(", ") : text);
    const server = serveFiles();
    const lines: string[] = [];
    for (const [action, subject, text = ""] of steps) {
      if (action === SHOW) {
        lines.push(`# ${subject}`, contents(subject));
        continue;
      }
      if (action !== RUN) {
        await preparations[action]?.(subject, text);
        continue;
      }
      const args: string[] = JSON.parse(subject.replaceAll("<root>", here()));
      const env: Record<string, string> = {
        HYDRA_DISCORD_API_URL: `http://127.0.0.1:${server.port}`,
        HYDRA_GITHUB_API_URL: `http://127.0.0.1:${server.port}`,
        PATH: guardedPath(),
        ...JSON.parse((text || "{}").replaceAll("<root>", here())),
      };
      if (platform) env.HYDRA_REFERENCE_PLATFORM = platform;
      const taken = args[0] === END_OF_OPTIONS ? [END_OF_OPTIONS, ...args] : args;
      lines.push(...described(JSON.parse(subject), await runCli(taken, env), exact).map(arranged));
      if (!watch) continue;
      const calls = arranged(CALLS.map(takeText).join("").replaceAll(WEBHOOK, "/webhooks/<secret>").trimEnd());
      lines.push(
        ...[calls, sentTexts().trimEnd(), `${statesOf(recordedStates())} | ${fleet()}`].filter((text) => text !== ""),
      );
    }
    if (fs.existsSync(join(here(), RUNNERS))) {
      for (const id of fs.readdirSync(join(here(), RUNNERS))) await endGroup(pidOf(id));
    }
    await server.stop(true);
    return lines.join("\n").replaceAll(/gui\/\d+/g, "gui/<uid>");
  },
};
