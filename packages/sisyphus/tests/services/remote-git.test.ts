import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getRemoteGitEnv, isContinuousIntegration } from "../../src/services/release/remote-git";

const BATCH_SSH = "ssh -o BatchMode=yes";

describe("remote git environment", () => {
  let repository: string;
  let globalConfig: string;

  beforeEach(async () => {
    repository = mkdtempSync(join(tmpdir(), "sisyphus-remote-git-"));
    globalConfig = join(repository, "global-gitconfig");
    await Bun.$`git init -q`.cwd(repository).quiet();
    await Bun.write(globalConfig, "");
  });

  afterEach(() => {
    rmSync(repository, { force: true, recursive: true });
  });

  function isolated(env: Record<string, string> = {}): Record<string, string> {
    return { GIT_CONFIG_GLOBAL: globalConfig, GIT_CONFIG_NOSYSTEM: "1", PATH: process.env.PATH ?? "", ...env };
  }

  async function resolveEnv(interactive: boolean, env: Record<string, string> = {}) {
    return getRemoteGitEnv(interactive, repository, isolated(env));
  }

  test("a run that cannot prompt disables terminal, credential-manager and SSH prompts", async () => {
    const env = await resolveEnv(false, { LANG: "C" });

    expect(env).toMatchObject({
      GCM_INTERACTIVE: "never",
      GIT_SSH_COMMAND: BATCH_SSH,
      GIT_TERMINAL_PROMPT: "0",
      LANG: "C",
    });
  });

  test("an interactive run keeps the inherited environment unchanged", async () => {
    const env = await resolveEnv(true, { GIT_SSH_COMMAND: "ssh -i key" });

    expect(env).toEqual(isolated({ GIT_SSH_COMMAND: "ssh -i key" }));
  });

  test("keeps the user's SSH command and adds batch mode to it", async () => {
    expect((await resolveEnv(false, { GIT_SSH_COMMAND: "ssh -i key" })).GIT_SSH_COMMAND).toBe(
      "ssh -i key -o BatchMode=yes",
    );

    await Bun.$`git config core.sshCommand ${"/usr/bin/ssh -F /dev/null"}`.cwd(repository).quiet();
    expect((await resolveEnv(false)).GIT_SSH_COMMAND).toBe("/usr/bin/ssh -F /dev/null -o BatchMode=yes");
  });

  test("leaves SSH programs that may not accept OpenSSH options untouched", async () => {
    expect((await resolveEnv(false, { GIT_SSH: "/usr/bin/plink" })).GIT_SSH_COMMAND).toBeUndefined();

    await Bun.$`git config core.sshCommand ${"/opt/bin/ssh-wrapper"}`.cwd(repository).quiet();
    expect((await resolveEnv(false)).GIT_SSH_COMMAND).toBeUndefined();

    await Bun.$`git config core.sshCommand ssh`.cwd(repository).quiet();
    await Bun.$`git config ssh.variant simple`.cwd(repository).quiet();
    expect((await resolveEnv(false)).GIT_SSH_COMMAND).toBeUndefined();
  });

  test("treats any CI value except empty, 0 and false as continuous integration", () => {
    expect(isContinuousIntegration({ CI: "true" })).toBe(true);
    expect(isContinuousIntegration({ CI: "1" })).toBe(true);
    expect(isContinuousIntegration({ CI: "false" })).toBe(false);
    expect(isContinuousIntegration({ CI: "" })).toBe(false);
    expect(isContinuousIntegration({})).toBe(false);
  });
});
