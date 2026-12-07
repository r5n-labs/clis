import { expect } from "bun:test";
import { type ClaudeShim, installClaudeShim, setupEnvironment } from "./claude-shim";
import { expectOk } from "./cli";
import { createRepo, type TestRepo } from "./git-repo";
import { runInTerminal, type TerminalResult } from "./terminal";

export type SetupOptions = {
  front?: readonly string[];
  env?: Record<string, string>;
  argv?: readonly string[];
  cwd?: string;
};

export async function setupRepo(): Promise<TestRepo> {
  const repo = await createRepo();
  await expectOk(repo, ["init", "--agents", "claude", "--skills", "claude"]);
  repo.write("README.md", "# fixture\n");
  await repo.commitAll("base");
  return repo;
}

export function runSetup(repo: TestRepo, shim: ClaudeShim, options: SetupOptions = {}): Promise<TerminalResult> {
  const environment = setupEnvironment(repo, options.front ?? [shim.directory], options.env);
  return runInTerminal(repo, options.argv ?? ["setup"], environment, options.cwd);
}

export type Session = { lines: string[]; stdout: string; stderr: string };

export async function afterSession(repo: TestRepo, script: string, options: SetupOptions = {}): Promise<Session> {
  const shim = installClaudeShim(repo, { script });
  const result = await runSetup(repo, shim, options);
  expect(result.exitCode).toBe(0);
  return { lines: result.stdout.split("\n"), stderr: result.stderr, stdout: result.stdout };
}
