import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { type AriOptions, type AriResult, ari, ariWithoutTerminal } from "./cli";
import type { TestRepo } from "./git-repo";
import { runInTerminal } from "./terminal";

export type UserScope = { home: string; outside: string; agents: string };
export type UserRun = { terminal?: boolean; env?: Record<string, string> };

const EXECUTABLE_MODE = 0o755;
const DEFAULT_AGENTS = ["claude", "codex"];
const NO_TRANSPILER_CACHE = { BUN_RUNTIME_TRANSPILER_CACHE_PATH: "0" };

export function userScope(repo: TestRepo, agents: readonly string[] = DEFAULT_AGENTS): UserScope {
  const home = join(repo.parent, "home");
  const outside = join(repo.parent, "outside");
  const bin = join(repo.parent, "agents");
  for (const directory of [home, outside, bin]) mkdirSync(directory, { recursive: true });
  for (const name of agents) addAgent({ agents: bin, home, outside }, name);
  return { agents: bin, home, outside };
}

export function addAgent(scope: UserScope, name: string): void {
  writeFileSync(join(scope.agents, name), `#!/bin/sh\necho "${name} 1.0.0"\n`);
  chmodSync(join(scope.agents, name), EXECUTABLE_MODE);
}

export function userPath(repo: TestRepo, scope: UserScope): string {
  return [join(repo.parent, "bin"), scope.agents, "/usr/bin", "/bin"].join(":");
}

export function userEnv(repo: TestRepo, scope: UserScope): Record<string, string> {
  return { ...NO_TRANSPILER_CACHE, PATH: userPath(repo, scope) };
}

export async function userInstall(
  repo: TestRepo,
  scope: UserScope,
  args: readonly string[],
  run: UserRun = {},
): Promise<AriResult> {
  return userRun(repo, scope, ["install", "--scope", "user", ...args], run);
}

export async function userInstallJson<T>(
  repo: TestRepo,
  scope: UserScope,
  args: readonly string[],
  run: UserRun = {},
): Promise<{ result: AriResult; report: T }> {
  const result = await userInstall(repo, scope, [...args, "--json"], run);
  if (result.stdout.length === 0) throw new Error(`ari install --scope user printed nothing: ${result.stderr}`);
  return { report: JSON.parse(result.stdout) as T, result };
}

export function removesFromHome(args: readonly string[]): boolean {
  const scope = args.indexOf("--scope");
  const user = args.includes("--scope=user") || (scope !== -1 && args[scope + 1] === "user");
  return args[0] === "uninstall" && user && !args.includes("--dry-run") && !args.includes("-d");
}

export async function ariAtHome(repo: TestRepo, args: readonly string[], options: AriOptions = {}): Promise<AriResult> {
  if (!removesFromHome(args)) return ari(repo, args, options);
  return runInTerminal(repo, args, options.env ?? {}, options.cwd ?? repo.root);
}

export function homeFiles(home: string): Record<string, string> {
  const files: Record<string, string> = {};
  const visit = (directory: string): void => {
    for (const name of readdirSync(directory)) {
      const path = join(directory, name);
      const relative = path.slice(home.length + 1);
      const stat = lstatSync(path);
      if (stat.isSymbolicLink()) files[relative] = `link:${readlinkSync(path)}`;
      else if (stat.isDirectory()) visit(path);
      else files[relative] = readFileSync(path, "utf8");
    }
  };
  if (existsSync(home)) visit(home);
  return files;
}

export function changedFiles(before: Record<string, string>, after: Record<string, string>): string[] {
  const names = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...names].filter((name) => before[name] !== after[name]).sort();
}

export function writeHomeFile(scope: UserScope, file: string, text: string): string {
  const path = join(scope.home, file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  return path;
}

export async function userRun(
  repo: TestRepo,
  scope: UserScope,
  argv: readonly string[],
  run: UserRun = {},
): Promise<AriResult> {
  const env = { ...userEnv(repo, scope), ...run.env };
  if (run.terminal === true) return runInTerminal(repo, argv, env, scope.outside);
  return ariWithoutTerminal(repo, argv, { cwd: scope.outside, env });
}

export async function userRunJson<T>(
  repo: TestRepo,
  scope: UserScope,
  argv: readonly string[],
  run: UserRun = {},
): Promise<{ result: AriResult; report: T }> {
  const result = await userRun(repo, scope, [...argv, "--json"], run);
  if (result.stdout.length === 0) throw new Error(`ari ${argv.join(" ")} printed nothing: ${result.stderr}`);
  return { report: JSON.parse(result.stdout) as T, result };
}
