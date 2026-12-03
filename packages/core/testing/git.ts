import { type ProcessResult, runProcess, runProcessSync } from "./process";

const FIXTURE_NAME = "Fixture";
const FIXTURE_EMAIL = "fixture@example.invalid";
const DEFAULT_BRANCH = "main";

export type InitRepositoryOptions = { branch?: string; commit?: string };

export function isolatedGitEnv(extra: Record<string, string | undefined> = {}): Record<string, string | undefined> {
  return { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", ...extra };
}

export async function git(cwd: string, ...args: string[]): Promise<string> {
  return gitOutput(args, cwd, await runProcess(["git", ...args], { cwd, env: isolatedGitEnv() }));
}

export function gitSync(cwd: string, ...args: string[]): string {
  return gitOutput(args, cwd, runProcessSync(["git", ...args], { cwd, env: isolatedGitEnv() }));
}

export function initRepository(directory: string, options: InitRepositoryOptions = {}): void {
  gitSync(directory, "init", "-q", "-b", options.branch ?? DEFAULT_BRANCH);
  gitSync(directory, "config", "user.name", FIXTURE_NAME);
  gitSync(directory, "config", "user.email", FIXTURE_EMAIL);
  gitSync(directory, "config", "commit.gpgsign", "false");
  if (options.commit === undefined) return;
  gitSync(directory, "add", "-A");
  gitSync(directory, "commit", "-q", "--allow-empty", "-m", options.commit);
}

function gitOutput(args: readonly string[], cwd: string, result: ProcessResult): string {
  if (result.exitCode !== 0) throw new Error(`git ${args.join(" ")} failed in ${cwd}: ${result.stderr.trim()}`);
  return result.stdout.trim();
}
