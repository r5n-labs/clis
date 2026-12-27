import fs from "node:fs";
import { join } from "node:path";
import { requireOwnHome } from "./own-home";
import { unframed } from "./reference-cli";
import { checkout, input, loadSource, plain, type Query } from "./reference-kit";
import { standInForPeople } from "./reference-presence";
import { at, root, shell } from "./reference-story";

type Step = { key?: string; prepared?: string; seated?: boolean; vars?: Record<string, string>; words?: string[] };

const COMMAND = "permission-command";
const QUESTION = "[y/N] ";
const PERMISSION = ".ari/agent-approvals.json";
const REASONS = "reasons";
const TIME = /\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z/g;
const COLUMNS = 200;
const ROWS = 50;
const WAIT_MS = 60_000;
const POLL_MS = 10;

const words = (given: string[]): string[] => {
  const program = process.argv.slice(1, process.argv.indexOf(checkout) + 1);
  return [process.execPath, ...process.execArgv, ...program, COMMAND, JSON.stringify(given)];
};

const environment = (vars: Record<string, string>): Record<string, string> => {
  const given = Object.entries(vars).map(([name, value]) => [name, value.replaceAll("<dir>", root)]);
  const own = {
    ARI_TEST_PRESENCE: "unavailable",
    ARI_TEST_PRESENCE_REASONS: at(REASONS),
    NO_COLOR: "1",
    TERM: "xterm",
  };
  return { ...process.env, ...own, ...Object.fromEntries(given) } as Record<string, string>;
};

async function seated(step: Step): Promise<unknown[]> {
  let shown = "";
  const terminal = new Bun.Terminal({
    cols: COLUMNS,
    data: (_terminal, data) => {
      shown += new TextDecoder().decode(data);
    },
    rows: ROWS,
  });
  const child = Bun.spawn(words(step.words ?? []), { cwd: root, env: environment(step.vars ?? {}), terminal });
  const deadline = Date.now() + WAIT_MS;
  try {
    while (step.key !== undefined && !shown.includes(QUESTION) && child.exitCode === null) {
      if (Date.now() > deadline) throw new Error(`Nobody was asked: ${shown}`);
      await Bun.sleep(POLL_MS);
    }
    if (step.key !== undefined && child.exitCode === null) terminal.write(step.key);
    const code = await child.exited;
    await Bun.sleep(POLL_MS);
    return [code, unframed(Bun.stripANSI(shown).replaceAll("\r\n", "\n"))];
  } finally {
    child.kill();
    terminal.close();
  }
}

async function piped(step: Step): Promise<unknown[]> {
  const env = environment(step.vars ?? {});
  const child = Bun.spawn(words(step.words ?? []), { cwd: root, env, stderr: "pipe", stdin: "ignore", stdout: "pipe" });
  const [out, err] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
  return [await child.exited, out, unframed(Bun.stripANSI(err))];
}

const written = (path: string): string | null => (fs.existsSync(at(path)) ? fs.readFileSync(at(path), "utf8") : null);

export const permissionQueries: Record<string, Query> = {
  [COMMAND]: async () => {
    requireOwnHome(root);
    await standInForPeople();
    const { defineCli } = await import(join(checkout, "packages/core/index.ts"));
    const { install } = await loadSource("commands/install.ts");
    const { uninstall } = await loadSource("commands/uninstall.ts");
    const cli = defineCli({ bin: "ari", commands: [install, uninstall], description: "x", name: "x", version: "0" });
    const code: number = await cli.run(input(0));
    return new Promise<string>(() => process.stdout.write("", () => process.exit(code)));
  },
  "permission-story": async () => {
    requireOwnHome(root);
    const lines: string[] = [];
    for (const step of input(0) as Step[]) {
      if (step.prepared !== undefined) shell(step.prepared);
      const ended = step.words === undefined ? [] : await (step.seated ? seated(step) : piped(step));
      lines.push(JSON.stringify([...ended, written(PERMISSION), written(REASONS)]).replace(TIME, "<time>"));
    }
    return plain(lines.join("\n"));
  },
};
