import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { checkout, input, plain, type Query, tree } from "./reference-kit";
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
const SEAT = { cols: 1000, rows: 50 };
const COMPLAINT = "! ";
const COLOUR = new RegExp(`${String.fromCharCode(27)}\\[[0-9;?]*[A-Za-z]`, "g");
const FRAMED = /^[│◇●▲■◆└] {2}/;
const FRAME_ONLY = /^[│└\s]*$/;
const ERRNO_CAUSE = /E[A-Z]+: [^,"]+, \w+(?: '[^']*')?(?: -> '[^']*')?/g;
const PARSER_CAUSE = /JSON Parse error: (?:[^"\n\\]|\\.)*/g;
const VERSION: string = JSON.parse(readFileSync(join(checkout, "packages/argus/package.json"), "utf8")).version;

const keptByBun = (args: string[]) => (args[0] === END_OF_OPTIONS ? [END_OF_OPTIONS, ...args] : args);
const command = (args: string[]) => ["bun", "--no-env-file", "--preload", NO_NETWORK, CLI_ENTRY, ...keptByBun(args)];
const variables = (text = ""): Record<string, string> => ({
  ...(process.env as Record<string, string>),
  ...JSON.parse(text || "{}"),
});
const located = (text: string) => text.replaceAll("<dir>", process.cwd());

function lasting(text: string): string {
  return plain(text)
    .replaceAll(VERSION, "<version>")
    .replaceAll(ERRNO_CAUSE, "<system>")
    .replaceAll(PARSER_CAUSE, "<not JSON>");
}

function shown(text: string, exact: boolean): string {
  const known = lasting(text);
  if (exact || known.startsWith("{")) return known;
  return known
    .replaceAll(COLOUR, "")
    .split("\n")
    .filter((line) => !FRAME_ONLY.test(line))
    .map((line) => line.replace(FRAMED, "").trim())
    .join("\n");
}

async function run(args: string[], text: string, exact: boolean): Promise<string[]> {
  const child = Bun.spawn(command(args), { env: variables(text), stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
  const streams = [
    ["out:", shown(stdout, exact)],
    ["err:", shown(stderr, exact)],
  ];
  return [`exit ${await child.exited}`, ...streams.filter(([, said]) => said !== "").flat()] as string[];
}

async function visit(args: string[], moves: Move[]): Promise<string[]> {
  let raw = "";
  let from = 0;
  const terminal = new Bun.Terminal({
    ...SEAT,
    data(_terminal, data) {
      raw += new TextDecoder().decode(data);
    },
  });
  const child = Bun.spawn(command(args), { env: { ...variables(), TERM: "xterm-256color" }, terminal });
  const screen = () => Bun.stripANSI(raw);
  try {
    for (const [wait, ...keys] of moves) {
      const mark = wait.startsWith(COMPLAINT) ? wait.slice(COMPLAINT.length) : `◆  ${wait}`;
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

const preparations: Record<string, (path: string, text: string) => void> = {
  dir: (path) => mkdirSync(path, { recursive: true }),
  link: (path, target) => symlinkSync(located(target), path),
  mode: (path, bits) => chmodSync(path, Number.parseInt(bits, OCTAL_RADIX)),
  put: (path, text) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, located(text));
  },
};

export const cliQueries: Record<string, Query> = {
  "cli-course": async () => {
    const { exact = false, steps } = input(0) as Course;
    const lines: string[] = [];
    for (const [action, subject, text = ""] of steps) {
      if (action === "show") {
        lines.push(`# ${subject}`, contents(subject));
        continue;
      }
      const prepare = preparations[action];
      if (prepare) {
        prepare(subject, text);
        continue;
      }
      const words: string[] = JSON.parse(subject);
      const args = words.map(located);
      const said = action === "run" ? await run(args, text, exact) : await visit(args, JSON.parse(text || "[]"));
      lines.push(`$ argus ${JSON.stringify(words)}`, ...said);
    }
    return lines.join("\n");
  },
};
