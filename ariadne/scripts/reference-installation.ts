import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { requireInside, requireOwnHome } from "./own-home";
import { inputFile, loadSource, plain, type Query } from "./reference-kit";

type Act = (...args: never[]) => unknown;
type Environment = Record<string, string | undefined>;
type Variables = Record<string, string>;
type Place = [name: string, path: string];
type Managed = { base: string; file: string; receipts: { directory: string; store: string } };
type Guard = (root: string, env: Environment) => void;
type Choice = { agents: string[] | null; env: Variables; hooksOnly: boolean; others: string[] };
type Check = { detail: string; hint: string | null; name: string; ok: boolean };

const DIRECTORIES_FILE = "user-directories.json";
const LOCK_FILE = "install.lock";
const CLAUDE_STATE = ".claude.json";
const MCP_STORE = "mcp.json";
const OLD_SKILLS_STORE = "skills.json";
const ARI_ON_PATH = "ari on PATH";
const PROGRAMS = "files/bin";

const claudeStates = ({ CLAUDE_CONFIG_DIR: configured, HOME: home }: Environment): string[] =>
  [home || homedir(), ...(configured ? [configured] : [])].map((directory) => join(directory, CLAUDE_STATE));

async function placesOfInstallation(): Promise<(env: Environment) => Place[]> {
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
  const inState = [STATE_FILE, NOTICES_FILE, SEEN_FILE, cache.CACHE_FILE, cache.LOCK_FILE];
  const stores = [hooks.USER_RECEIPTS_STORE, skill.USER_SKILLS_STORE, MCP_STORE, OLD_SKILLS_STORE, LOCK_FILE];
  const agents: string[] = hooks.USER_AGENTS;
  return (env) => {
    const [state, receipts]: [string, string] = [userState(env), userReceipts(env)];
    const home = { base: userHome(env), receipts, scope: "user" };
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
  };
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

export async function installationGuard(): Promise<Guard> {
  const placesAt = await placesOfInstallation();
  return (root, env) => {
    requireOwnHome(root, env);
    requireInside(process.cwd(), homedir());
    const places = placesAt(env);
    for (const [, path] of places) requireInside(root, path);
    const made = places.find(([name]) => name === "directories")?.[1] ?? "";
    for (const path of madeDirectories(made)) requireInside(root, path);
  };
}

const placed = (root: string, given: Variables): Variables =>
  Object.fromEntries(Object.entries(given).map(([name, value]) => [name, value.replaceAll("<root>", root)]));

export async function installationActs(root: string, home: string): Promise<Record<string, Act>> {
  const user = await loadSource("services/install/user-install.ts");
  const guard = await installationGuard();
  const guarded = (given: Variables, run: (env: Environment) => unknown): unknown => {
    const env = { HOME: home, PATH: join(root, PROGRAMS), TMPDIR: root, ...placed(root, given) };
    guard(root, env);
    const before = process.env;
    process.env = { ...before, ...env };
    try {
      return run(env);
    } finally {
      process.env = before;
    }
  };
  const planned = ({ agents, hooksOnly }: Choice, env: Environment) =>
    user.planUserInstall({ agents: agents ?? undefined, hooksOnly }, env);
  const execute = (mode: string, choice: Choice) =>
    guarded(choice.env, (env) => {
      const plan = planned(choice, env);
      const { failed, files, rows } = user.executeUserInstall(plan, mode, env);
      const checks: Check[] = user.userSelfCheck(rows);
      return {
        checks: checks.map((check) => (check.name === ARI_ON_PATH ? { name: check.name } : check)),
        drift: user.userPlanDrift(plan, rows, choice.others),
        failed,
        files,
        names: rows.map(user.rowName),
        rows,
      };
    });
  return {
    applyUser: (choice: Choice) => execute("apply", choice),
    installationOfUser: ({ env: given }: Choice) => guarded(given, (env) => user.userInstallation(env)),
    planUser: (choice: Choice) =>
      guarded(choice.env, (env) => {
        const plan = planned(choice, env);
        const targets = plan.targets.map(({ managed: _managed, ...target }: { managed: Managed }) => target);
        return { ...plan, command: user.userInstallCommand(plan), targets };
      }),
    previewUser: (choice: Choice) => execute("preview", choice),
    putBytes: (path: string, latin: string) => {
      const file = join(root, path);
      requireInside(root, file);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, Buffer.from(latin, "latin1"));
    },
  };
}

const environmentOf = (root: string, given: Variables): Environment => ({
  HOME: root,
  TMPDIR: root,
  ...placed(root, given),
});

export const installationQueries: Record<string, Query> = {
  "installation-guard": async () => {
    const guard = await installationGuard();
    const answerAt = (root: string, given: Variables): string => {
      try {
        guard(root, environmentOf(root, given));
        return "inside";
      } catch (error) {
        if (error instanceof Error && error.message.includes("must not reach")) return "refused";
        throw error;
      }
    };
    const cases = JSON.parse(inputFile(0)) as [string, Variables][];
    return cases.map(([name, given]) => `${name} ${answerAt(join(process.cwd(), name), given)}`).join("\n");
  },
  "installation-places": async () => {
    const root = process.cwd();
    const placesAt = await placesOfInstallation();
    const lines = (JSON.parse(inputFile(0)) as Variables[]).flatMap((given) => [
      JSON.stringify(given),
      ...placesAt(environmentOf(root, given)).map((at) => at.join(" ")),
    ]);
    return plain(lines.join("\n"));
  },
};
