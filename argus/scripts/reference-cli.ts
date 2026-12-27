import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { hostname } from "node:os";
import { dirname, join, relative } from "node:path";
import { checkout, input, load, loadSource, plain, type Query, tree } from "./reference-kit";
import {
  counted,
  dated,
  namesPages,
  pages,
  plannedOptions,
  plannedVariables,
  saveReview,
  withSnapshot,
} from "./reference-reviews";
import { transcript } from "./reference-terminal";

type Step = [action: string, subject: string, text?: string];
type Course = { exact?: boolean; steps: Step[] };
type Move = [wait: string, ...keys: string[]];

const CLI_ENTRY = join(checkout, "packages/argus/src/cli.ts");
const NO_NETWORK = join(import.meta.dir, "reference-network.ts");
const END_OF_OPTIONS = "--";
const OCTAL_RADIX = 8;
const KEY_DELAY_MS = 25;
const POLL_INTERVAL_MS = 5;
const PROMPT_TIMEOUT_MS = 20_000;
const SUGGESTED_FROM = 3;
const ZONE = "America/New_York";
const SEAT = { cols: 1000, rows: 50 };
const COMPLAINT = /^[!~] /;
const COLOUR = new RegExp(`${String.fromCharCode(27)}\\[[0-9;?]*[A-Za-z]`, "g");
const FRAMED = /^[│◇●▲■◆└] {2}/;
const FRAME_ONLY = /^[│└\s]*$/;
const ERRNO_CAUSE = /\bE[A-Z]+: [^,"]+, \w+(?: '[^']*')?(?: -> '[^']*')?/g;
const PARSER_CAUSE = /(?<=caused by:[^"\n]*)JSON Parse error: .*|JSON Parse error: (?:[^"\n\\]|\\.)*/g;
const VERSION: string = JSON.parse(readFileSync(join(checkout, "packages/argus/package.json"), "utf8")).version;

const COMMIT_TIME = "2026-01-01T00:00:00Z";
const AUTHOR = {
  GIT_AUTHOR_DATE: COMMIT_TIME,
  GIT_AUTHOR_EMAIL: "tester@example.invalid",
  GIT_AUTHOR_NAME: "Tester",
  GIT_COMMITTER_DATE: COMMIT_TIME,
  GIT_COMMITTER_EMAIL: "tester@example.invalid",
  GIT_COMMITTER_NAME: "Tester",
  GIT_CONFIG_GLOBAL: "/dev/null",
};
const BUN_CACHES = [":(exclude)Library", ":(exclude).bun", ":(exclude).cache"];

const keptByBun = (args: string[]) => (args[0] === END_OF_OPTIONS ? [END_OF_OPTIONS, ...args] : args);
const command = (args: string[], options: string[] = []) => [
  "bun",
  "--no-env-file",
  "--preload",
  NO_NETWORK,
  ...options,
  CLI_ENTRY,
  ...keptByBun(args),
];
const located = (text: string) =>
  withSnapshot(text)
    .replaceAll("<dir>", process.cwd())
    .replaceAll("<host>", hostname())
    .replaceAll("<pid>", String(process.pid));
const variables = (text = ""): Record<string, string> => ({
  ...(process.env as Record<string, string>),
  ...JSON.parse(located(text) || "{}"),
});

function lasting(text: string): string {
  return namesPages(plain(text))
    .replaceAll(VERSION, "<version>")
    .replaceAll(ERRNO_CAUSE, "<system>")
    .replaceAll(PARSER_CAUSE, "<not JSON>");
}

function shown(text: string, exact: boolean, spaced = false): string {
  const known = lasting(text);
  if (exact || known.startsWith("{")) return counted(known);
  const lines = known
    .replaceAll(COLOUR, "")
    .split("\n")
    .filter((line) => (spaced && line.trim() === "") || !FRAME_ONLY.test(line))
    .map((line) => (spaced ? line.replace(FRAMED, "") : line.replace(FRAMED, "").trim()))
    .join("\n");
  return counted(lines);
}

type Launch = { env: Record<string, string>; options?: string[] };

async function run(args: string[], { env, options }: Launch, exact: boolean): Promise<string[]> {
  const child = Bun.spawn(command(args, options), { env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
  const streams = [
    ["out:", shown(stdout, exact, true)],
    ["err:", shown(stderr, exact)],
  ];
  return [`exit ${await child.exited}`, ...streams.filter(([, said]) => said !== "").flat()] as string[];
}

async function suggest(directory: string, text: string): Promise<string[]> {
  const help = async (...more: string[]) => {
    const options = { cwd: directory, env: variables(text), stdin: "ignore", stderr: "pipe" } as const;
    const child = Bun.spawn(command(["--help", ...more]), options);
    const [stdout, stderr] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
    if ((await child.exited) !== 0 || stderr) throw new Error(`The help failed: ${stderr}`);
    return plain(stdout);
  };
  const section = (await help()).split("\nUsage:")[0]?.split("\n").slice(SUGGESTED_FROM).join("\n") ?? "";
  const columns = section.includes("<dir>") ? section.replaceAll(/^ +| +(?= )/gm, "") : section;
  return [JSON.stringify(JSON.parse(await help("--json")).suggestions), columns].filter((said) => said !== "");
}

async function visit(args: string[], moves: Move[]): Promise<string[]> {
  let raw = "";
  let from = 0;
  const decoder = new TextDecoder();
  const terminal = new Bun.Terminal({
    ...SEAT,
    data(_terminal, data) {
      raw += decoder.decode(data, { stream: true });
    },
  });
  const child = Bun.spawn(command(args), { env: { ...variables(), TERM: "xterm-256color", TZ: ZONE }, terminal });
  const screen = () => Bun.stripANSI(raw);
  try {
    for (const [wait, ...keys] of moves) {
      const mark = COMPLAINT.test(wait) ? wait.replace(COMPLAINT, "") : `◆  ${wait}`;
      const deadline = Date.now() + PROMPT_TIMEOUT_MS;
      while (!screen().slice(from).includes(mark)) {
        if (Date.now() > deadline || child.exitCode !== null)
          throw new Error(`The terminal never showed '${wait}': ${screen().slice(from)}`);
        await Bun.sleep(POLL_INTERVAL_MS);
      }
      await Bun.sleep(KEY_DELAY_MS);
      from = keys.length ? screen().length : screen().indexOf(mark, from) + mark.length;
      for (const key of keys) {
        terminal.write(key);
        await Bun.sleep(KEY_DELAY_MS);
      }
    }
    const timer = setTimeout(() => child.kill(), PROMPT_TIMEOUT_MS);
    const code = await child.exited;
    clearTimeout(timer);
    await Bun.sleep(KEY_DELAY_MS);
    return [`exit ${code}`, lasting(transcript(screen()))];
  } finally {
    child.kill();
    terminal.close();
  }
}

function contents(path: string): string {
  if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) return plain(`-> ${readlinkSync(path)}`);
  if (!existsSync(path)) return "nothing";
  return plain(statSync(path).isDirectory() ? tree(path) : readFileSync(path, "utf8"));
}

function git(...words: string[]): void {
  const ran = Bun.spawnSync(["git", ...words], { env: { ...variables(), ...AUTHOR } });
  if (ran.exitCode !== 0) throw new Error(`git ${words.join(" ")} failed: ${ran.stderr}`);
}

function commitAll(): void {
  git("init", "--quiet");
  git("add", "--force", ".", ...BUN_CACHES);
  git("commit", "--quiet", "-m", "fixture");
}

const preparations: Record<string, (path: string, text: string) => Promise<void> | void> = {
  commit: commitAll,
  date: dated,
  dir: (path) => mkdirSync(path, { recursive: true }),
  link: (path, target) => symlinkSync(located(target), path),
  mode: (path, bits) => chmodSync(path, Number.parseInt(bits, OCTAL_RADIX)),
  pad: (path, bytes) => writeFileSync(path, readFileSync(path, "utf8").padEnd(Number(bytes))),
  save: saveReview,
  remove: (path) => rmSync(path, { force: true, recursive: true }),
  put: (path, text) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, located(text));
  },
};

export const cliQueries: Record<string, Query> = {
  "cli-close-words": async () => {
    const { closeMatches, didYouMean } = await load("packages/core/src/util/did-you-mean.ts");
    const candidates: string[] = input(1);
    return (input(0) as string[])
      .map((word) => {
        const matches: string[] = closeMatches(word, candidates);
        return `${word} ${JSON.stringify(matches)} ${didYouMean(matches)}`;
      })
      .join("\n");
  },
  "command-relative": () =>
    (input(0) as string[]).map((pair) => JSON.stringify(relative(...(pair.split(" ") as [string, string])))).join("\n"),
  "command-only": async () => {
    const { loadReview } = await loadSource("commands/shared.ts");
    writeFileSync("config.json", JSON.stringify({ version: 1, root: ".", questions: {} }));
    const globs = (only: string) => loadReview({ config: "config.json", only }).only;
    return (input(0) as string[]).map((only) => JSON.stringify(globs(only))).join("\n");
  },
  "cli-course": async () => {
    const { exact = false, steps } = input(0) as Course;
    const lines: string[] = [];
    for (const [action, asked, text = ""] of steps) {
      const subject = withSnapshot(asked);
      if (action === "show" || action === "pages") {
        lines.push(`# ${asked}`, action === "show" ? contents(subject) : pages(subject));
        continue;
      }
      if (action === "suggest") {
        lines.push(`? ${subject} ${text}`.trimEnd(), ...(await suggest(subject, text)));
        continue;
      }
      const prepare = preparations[action];
      if (prepare) {
        await prepare(subject, text);
        continue;
      }
      const args: string[] = JSON.parse(asked).map(located);
      const planned = { env: { ...variables(), ...plannedVariables(located(text)) }, options: plannedOptions };
      const launch = action === "replan" ? planned : { env: variables(action === "run" ? text : "") };
      const said = action === "visit" ? await visit(args, JSON.parse(text || "[]")) : await run(args, launch, exact);
      lines.push(`$ argus ${asked}`, ...said);
    }
    return lines.join("\n");
  },
};

export { commitAll, shown, variables };
