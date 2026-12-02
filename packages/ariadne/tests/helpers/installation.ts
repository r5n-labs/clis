import { chmodSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { TestRepo } from "./git-repo";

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
