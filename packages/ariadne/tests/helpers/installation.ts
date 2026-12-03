import { chmodSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type AriResult, ari } from "./cli";
import type { TestRepo } from "./git-repo";

export type InstallOptions = { withAri?: boolean; env?: Record<string, string> };
export type Installer<Report> = {
  install: (args: readonly string[], options?: InstallOptions) => Promise<AriResult>;
  installJson: (args: readonly string[], options?: InstallOptions) => Promise<{ result: AriResult; report: Report }>;
};

export const SETUP = ["--init", "--agent", "claude,codex", "--yes"];

const EXECUTABLE_MODE = 0o755;
const FAKE_AGENTS = ["claude", "codex"];

export async function prepareInstallation(repo: TestRepo): Promise<void> {
  repo.write("README.md", "# fixture\n");
  await repo.commitAll("base");
  const agents = join(repo.parent, "agents");
  mkdirSync(agents);
  for (const name of FAKE_AGENTS) {
    writeFileSync(join(agents, name), `#!/bin/sh\necho "${name} 1.0.0"\n`);
    chmodSync(join(agents, name), EXECUTABLE_MODE);
  }
  const tools = join(repo.parent, "tools");
  mkdirSync(tools);
  symlinkSync(Bun.which("git") ?? "/usr/bin/git", join(tools, "git"));
}

export function installationPath(repo: TestRepo, withAri = true): string {
  const bin = withAri ? [join(repo.parent, "bin")] : [];
  return [...bin, join(repo.parent, "agents"), join(repo.parent, "tools"), "/usr/bin", "/bin"].join(":");
}

export function installer<Report>(current: () => TestRepo): Installer<Report> {
  const install = (args: readonly string[], options: InstallOptions = {}): Promise<AriResult> => {
    const repo = current();
    return ari(repo, ["install", ...args], { env: { PATH: installationPath(repo, options.withAri), ...options.env } });
  };
  return {
    install,
    installJson: async (args, options) => {
      const result = await install([...args, "--json"], options);
      if (result.stdout.length === 0) throw new Error(`ari install printed nothing: ${result.stderr}`);
      return { report: JSON.parse(result.stdout) as Report, result };
    },
  };
}
