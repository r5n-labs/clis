import fs from "node:fs";
import { dirname, join } from "node:path";
import { requireInside, requireOwnHome } from "./own-home";
import type { Act } from "./reference-guard";
import { inputFile, loadSource, plain, type Query, sourceRoot } from "./reference-kit";
import { filesUnder } from "./reference-store";

type Payload = string | object;
type Asked = [agent: string, event: string, file: string];

export const NO_UPDATE_CHECK = { ARI_UPDATE_CHECK: "0" };

const NO_NETWORK = join(import.meta.dir, "reference-network.ts");
const ROOT_MARK = "<root>";
const CLOSED = "closed";
const WITHOUT_INPUT = ["sh", "-c", 'exec "$0" "$@" <&-'];
const HOME_SUFFIX = ".home";
const USER_STATE = ".ari";
const UPDATE_CACHE = join(USER_STATE, "update.json");

export async function hookActs(root: string): Promise<Record<string, Act>> {
  const { agentHooksText } = await loadSource("services/hooks/install.ts");
  const { hookAdapter, respondToHook } = await loadSource("services/hooks/registry.ts");
  const { version } = await loadSource("../package.json");
  const placed = (text: string) => text.replaceAll(ROOT_MARK, root);
  const unversioned = (text: string) => text.replaceAll(`this is ${version}`, "this is <version>");
  const home = (): string => {
    const own = process.env.HOME ?? "";
    requireOwnHome(process.cwd());
    requireInside(root + HOME_SUFFIX, own);
    return own;
  };
  return {
    hook: async (agent: string, event: string, payload: Payload, cwd = ROOT_MARK) => {
      home();
      const given = placed(typeof payload === "string" ? payload : JSON.stringify(payload));
      const { stdout, warning } = await respondToHook(agent, event, given, placed(cwd));
      return [unversioned(stdout), warning];
    },
    own: (path: string, text: string | null) => {
      const place = join(home(), path);
      requireInside(root + HOME_SUFFIX, place);
      if (text === null) return fs.rmSync(place, { force: true });
      fs.mkdirSync(dirname(place), { recursive: true });
      fs.writeFileSync(place, placed(text));
    },
    owned: () => (fs.existsSync(join(home(), USER_STATE)) ? filesUnder(home(), USER_STATE).map(unversioned) : []),
    register: (agent: string) => {
      const adapter = hookAdapter(agent);
      const path = join(root, adapter.file);
      fs.mkdirSync(dirname(path), { recursive: true });
      fs.writeFileSync(path, agentHooksText(adapter, null));
    },
  };
}

const reported = (text: string): string =>
  text
    .split("\n")
    .map((line) => line.replace(/^[│▲●]\s*/, ""))
    .filter((line) => line !== "")
    .join("\n");

function ranHook([agent, event, file]: Asked): string {
  const input = join(process.cwd(), file);
  requireInside(process.cwd(), input);
  const words = ["bun", "--no-env-file", "--preload", NO_NETWORK, join(sourceRoot, "cli.ts"), "hook", agent, event];
  const isClosed = file === CLOSED;
  const { exitCode, stderr, stdout } = Bun.spawnSync(isClosed ? [...WITHOUT_INPUT, ...words] : words, {
    cwd: join(process.cwd(), "work"),
    env: { ...process.env, ...NO_UPDATE_CHECK },
    stdin: isClosed ? "ignore" : Bun.file(input),
  });
  if (fs.existsSync(join(process.cwd(), UPDATE_CACHE))) throw new Error(`ari hook ${event} asked for a newer release`);
  const warned = stderr.toString();
  return JSON.stringify([agent, event, file, exitCode, stdout.toString(), exitCode === 0 ? warned : reported(warned)]);
}

function putConfig(home: string, content: string, isOdd: boolean): void {
  const path = join(home, ".codex", "config.toml");
  const placed = (text: string) =>
    text
      .replaceAll("%", () => 'trust_level = "trusted"')
      .replaceAll("@", () => join(home, "work"))
      .replaceAll("~", () => home);
  requireInside(home, dirname(path));
  fs.rmSync(path, { force: true, recursive: true });
  fs.mkdirSync(dirname(path), { recursive: true });
  const odd: Record<string, () => void> = {
    dangling: () => fs.symlinkSync("nowhere", path),
    directory: () => fs.mkdirSync(path),
    gone: () => {},
  };
  const bytes = isOdd ? Buffer.from(content.slice("hex ".length), "hex") : Buffer.alloc(0);
  const text = placed(isOdd ? '\n[projects."@"]\n%\n' : content);
  const write = isOdd ? odd[content] : undefined;
  (write ?? (() => fs.writeFileSync(path, Buffer.concat([bytes, Buffer.from(text)]))))();
}

export const hookEventQueries: Record<string, Query> = {
  "codex-trust": async () => {
    const home = process.cwd();
    requireOwnHome(home);
    const { userAnswer } = await loadSource("services/hooks/user-scope.ts");
    const { hookAdapter } = await loadSource("services/hooks/registry.ts");
    const answers = (JSON.parse(inputFile(0)) as [string, string, boolean][]).map(([cwd, content, isOdd]) => {
      putConfig(home, content, isOdd);
      return userAnswer(hookAdapter("codex"), join(home, cwd));
    });
    return plain(answers.join("\n"));
  },
  "hook-command": () => {
    requireOwnHome(process.cwd());
    return plain((JSON.parse(inputFile(0)) as Asked[]).map(ranHook).join("\n"));
  },
};
