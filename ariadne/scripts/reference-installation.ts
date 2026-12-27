import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { requireInside, requireOwnHome } from "./own-home";
import { inputFile, loadSource, plain, type Query } from "./reference-kit";

type Environment = Record<string, string | undefined>;
type Place = [name: string, path: string];
type Managed = { base: string; file: string; receipts: { directory: string; store: string } };

const DIRECTORIES_FILE = "user-directories.json";
const LOCK_FILE = "install.lock";
const CLAUDE_STATE = ".claude.json";
const MCP_STORE = "mcp.json";
const OLD_SKILLS_STORE = "skills.json";

const claudeStates = ({ CLAUDE_CONFIG_DIR: configured, HOME: home }: Environment): string[] =>
  [home || homedir(), ...(configured ? [configured] : [])].map((directory) => join(directory, CLAUDE_STATE));

async function installationPlaces(env: Environment): Promise<Place[]> {
  const { userHome, userReceipts, userState } = await loadSource("services/integrations/user-paths.ts");
  const hooks = await loadSource("services/hooks/user-hooks.ts");
  const skill = await loadSource("services/install/user-skill.ts");
  const manifest = await loadSource("services/install/user-manifest.ts");
  const mcp = await loadSource("services/legacy/mcp.ts");
  const skills = await loadSource("services/legacy/skills.ts");
  const { NOTICES_FILE } = await loadSource("services/hooks/notice.ts");
  const { SEEN_FILE } = await loadSource("services/hooks/user-scope.ts");
  const cache = await loadSource("services/update/cache.ts");
  const { STATE_FILE } = await loadSource("services/update/enabled.ts");
  const [state, receipts]: [string, string] = [userState(env), userReceipts(env)];
  const inState = [STATE_FILE, NOTICES_FILE, SEEN_FILE, cache.CACHE_FILE, cache.LOCK_FILE];
  const stores = [hooks.USER_RECEIPTS_STORE, skill.USER_SKILLS_STORE, MCP_STORE, OLD_SKILLS_STORE, LOCK_FILE];
  const home = { base: userHome(env), receipts, scope: "user" };
  const agents: string[] = hooks.USER_AGENTS;
  const old = agents.flatMap((agent): Place[] => {
    const server = mcp.legacyMcpTarget(agent);
    const file: Managed | null = server === undefined ? null : mcp.legacyMcpFile(server, home);
    const target = skills.legacySkillTarget(agent);
    const files: Managed[] = target === undefined ? [] : skills.legacySkillFiles(target, home);
    for (const { receipts: kept } of [...(file === null ? [] : [file]), ...files])
      if (kept.directory !== receipts || !stores.includes(kept.store)) throw new Error(`No place for ${kept.store}`);
    return [
      ...(file === null ? [] : [[`mcp ${agent}`, join(file.base, file.file)] as Place]),
      ...files.map((each): Place => [`old skill ${agent}`, join(each.base, each.file)]),
    ];
  });
  return [
    ["state", state],
    ["receipts", receipts],
    ["manifest", manifest.userManifestPath(env)],
    ["directories", join(receipts, DIRECTORIES_FILE)],
    ...inState.map((name): Place => [name, join(state, name)]),
    ...stores.map((name): Place => [name, join(receipts, name)]),
    ...agents.map((agent): Place => [`hooks ${agent}`, hooks.userHookPath(agent, env)]),
    ...skill.USER_SKILLS.map((name: string): Place => [`skill ${name}`, skill.userSkillPath(name, env)]),
    ...claudeStates(env).map((path): Place => ["claude state", path]),
    ...old,
  ];
}

function madeDirectories(path: string): string[] {
  if (!existsSync(path)) return [];
  try {
    const known: unknown = JSON.parse(readFileSync(path, "utf8"));
    return Array.isArray(known) ? known.filter((each) => typeof each === "string") : [];
  } catch (error) {
    if (error instanceof SyntaxError) return [];
    throw error;
  }
}

export async function requireInstallationInside(root: string, env: Environment = process.env): Promise<void> {
  requireOwnHome(root, env);
  requireInside(process.cwd(), homedir());
  const places = await installationPlaces(env);
  for (const [, path] of places) requireInside(root, path);
  const made = places.find(([name]) => name === "directories")?.[1] ?? "";
  for (const path of madeDirectories(made)) requireInside(root, path);
}

const environmentOf = (root: string, given: Record<string, string>): Environment => ({
  HOME: root,
  TMPDIR: root,
  ...Object.fromEntries(Object.entries(given).map(([name, value]) => [name, value.replaceAll("<root>", root)])),
});

export const installationQueries: Record<string, Query> = {
  "installation-guard": async () => {
    const lines: string[] = [];
    for (const [name, given] of JSON.parse(inputFile(0)) as [string, Record<string, string>][]) {
      const root = join(process.cwd(), name);
      const answer = await requireInstallationInside(root, environmentOf(root, given)).then(
        () => "inside",
        (error: Error) => (error.message.includes("must not reach") ? "refused" : error.message),
      );
      lines.push(`${name} ${answer}`);
    }
    return plain(lines.join("\n"));
  },
  "installation-places": async () => {
    const root = process.cwd();
    const lines: string[] = [];
    for (const given of JSON.parse(inputFile(0)) as Record<string, string>[]) {
      const places = await installationPlaces(environmentOf(root, given));
      lines.push(JSON.stringify(given), ...places.map((at) => at.join(" ")));
    }
    return plain(lines.join("\n"));
  },
};
