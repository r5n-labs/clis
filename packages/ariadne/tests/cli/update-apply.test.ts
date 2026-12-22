import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Exit } from "@r5n/cli-core";
import { runProcess } from "@r5n/cli-core/testing";
import { continueUserInstall, runManager } from "../../src/services/update/apply";
import { type AriResult, ariWithoutTerminal, cliEnv, TERMINAL_ENTRY } from "../helpers/cli";
import { distTags, type FakeRegistry, fakeRegistry } from "../helpers/fake-registry";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { installationPath, prepareInstallation } from "../helpers/installation";
import {
  fixtureEntry,
  homeOf,
  NEWER_VERSION,
  RUNNING_VERSION,
  shimDirectory,
  updateEnv,
  writeShim,
} from "../helpers/update";

type Failure = { error: { _tag: string; message: string; hint: string } };
type UpdateDocument = { method: string | null; command: string | null; userInstall: string | null };
type Rig = { bin: string; managerLog: string; ariLog: string; env: Record<string, string> };
type RigOptions = { manager: string; exitCode?: number; installs?: string | null };

const STORES: Readonly<Record<string, string>> = {
  bun: ".bun/install/global/node_modules/@r5n/ariadne",
  npm: "npm-prefix/lib/node_modules/@r5n/ariadne",
  pnpm: `Library/pnpm/global/5/.pnpm/@r5n+ariadne@${RUNNING_VERSION}/node_modules/@r5n/ariadne`,
  yarn: ".config/yarn/global/node_modules/@r5n/ariadne",
};
const COMMANDS: Readonly<Record<string, string>> = {
  bun: "bun add -g",
  npm: "npm install -g",
  pnpm: "pnpm add -g",
  yarn: "yarn global add",
};
const MANAGER_FAILURE = 3;
const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }, { initialise: false }));
let registry: FakeRegistry | null = null;

afterEach(async () => {
  await registry?.stop();
  registry = null;
});

function serve(latest: string): FakeRegistry {
  registry = fakeRegistry(distTags({ latest }));
  return registry;
}

function rig({ manager, exitCode = 0, installs = NEWER_VERSION }: RigOptions): Rig {
  const bin = shimDirectory(repo, "path-bin");
  const logs = shimDirectory(repo, "logs");
  const versionFile = join(logs, "installed-version");
  const managerLog = join(logs, "manager.log");
  const ariLog = join(logs, "ari.log");
  writeFileSync(versionFile, `${RUNNING_VERSION}\n`);
  writeShim(
    bin,
    "ari",
    [
      `if [ "$1" = "--version" ]; then read v < "${versionFile}"; echo "Ariadne $v"; exit 0; fi`,
      `printf '%s %s\\n' "$PWD" "$*" >> "${ariLog}"`,
    ].join("\n"),
  );
  writeShim(
    bin,
    manager,
    [
      `printf '%s %s\\n' "$PWD" "$*" >> "${managerLog}"`,
      ...(installs === null ? [] : [`printf '%s\\n' "${installs}" > "${versionFile}"`]),
      `exit ${exitCode}`,
    ].join("\n"),
  );
  return { ariLog, bin, env: { ...cliEnv(repo), PATH: bin }, managerLog };
}

function logOf(path: string): string | null {
  return existsSync(path) ? readFileSync(path, "utf8") : null;
}

function writeManifest(): void {
  const state = join(homeOf(repo), ".ari");
  mkdirSync(state, { recursive: true });
  writeFileSync(join(state, "user-install.json"), "{}\n");
}

async function fromEntry(
  entry: string,
  args: readonly string[],
  env: Record<string, string>,
  cwd: string = repo.root,
): Promise<AriResult> {
  return runProcess([process.execPath, entry, ...args], { cwd, env });
}

function failure(result: AriResult): Failure["error"] {
  expect(result.exitCode).toBe(1);
  return (JSON.parse(result.stdout) as Failure).error;
}

describe("the install method", () => {
  test.each(Object.keys(STORES).map((method) => [method] as const))(
    "a %s global install reports its manager and the exact update command",
    async (method) => {
      const fake = serve(NEWER_VERSION);
      const entry = fixtureEntry(repo, STORES[method] ?? "", false);

      const result = await fromEntry(entry, ["update", "--json"], { ...cliEnv(repo), ...updateEnv(fake.url) });

      expect(result.exitCode, result.stderr).toBe(0);
      expect(JSON.parse(result.stdout)).toMatchObject({
        command: `${COMMANDS[method]} @r5n/ariadne@${NEWER_VERSION}`,
        method,
      });
    },
  );

  test("a source checkout reports no method and no command", async () => {
    const fake = serve(NEWER_VERSION);

    const result = await ariWithoutTerminal(repo, ["update", "--json"], { env: updateEnv(fake.url) });

    expect(JSON.parse(result.stdout)).toMatchObject({ command: null, method: null });
  });
});

describe("the refusals of --apply", () => {
  test("inside ARI_RUN it refuses before any request or process", async () => {
    const fake = serve(NEWER_VERSION);
    const tools = rig({ manager: "bun" });
    const entry = fixtureEntry(repo, STORES.bun ?? "", true);
    const env = { ...tools.env, ...updateEnv(fake.url), ARI_RUN: "run-1" };

    expect(failure(await fromEntry(entry, ["update", "--apply", "--json"], env))._tag).toBe("UpdateInsideRun");
    const text = await fromEntry(entry, ["update", "--apply"], env);
    expect(text.exitCode).toBe(1);
    expect(text.stderr).toContain("refuses to run inside an unattended 'ari run'");
    expect(fake.requests).toEqual([]);
    expect(logOf(tools.managerLog)).toBeNull();
  });

  test("without a terminal, or with --json in one, it refuses with UpdateNeedsTerminal", async () => {
    const fake = serve(NEWER_VERSION);
    const tools = rig({ manager: "bun" });
    const env = { ...tools.env, ...updateEnv(fake.url) };
    const piped = fixtureEntry(repo, STORES.bun ?? "", false);

    expect(failure(await fromEntry(piped, ["update", "--apply", "--json"], env))._tag).toBe("UpdateNeedsTerminal");
    const plain = await fromEntry(piped, ["update", "--apply"], env);
    expect(plain.exitCode).toBe(1);
    expect(plain.stderr).toContain("stdin and stdout must both be terminals");

    const terminal = fixtureEntry(repo, STORES.npm ?? "", true);
    expect(failure(await fromEntry(terminal, ["update", "--apply", "--json"], env))._tag).toBe("UpdateNeedsTerminal");
    expect(fake.requests).toEqual([]);
    expect(logOf(tools.managerLog)).toBeNull();
  });

  test("in a terminal from a source checkout it names the path and both common commands", async () => {
    const fake = serve(NEWER_VERSION);
    const env = { ...cliEnv(repo), ...updateEnv(fake.url) };

    const text = await runProcess([process.execPath, TERMINAL_ENTRY, "update", "--apply"], { cwd: repo.root, env });
    const dry = await ariWithoutTerminal(repo, ["update", "--dry-run", "--json"], { env: updateEnv(fake.url) });

    expect(text.exitCode).toBe(1);
    expect(text.stderr).toContain(TERMINAL_ENTRY);
    expect(text.stderr).toContain("'bun add -g @r5n/ariadne@latest'");
    expect(text.stderr).toContain("'npm install -g @r5n/ariadne@latest'");
    expect(failure(dry)._tag).toBe("UpdateMethodUnknown");
    expect(fake.requests).toEqual([]);
  });

  test("--dry-run works without a terminal, prints the command and runs nothing", async () => {
    const fake = serve(NEWER_VERSION);
    const tools = rig({ manager: "bun" });
    const entry = fixtureEntry(repo, STORES.bun ?? "", false);
    const env = { ...tools.env, ...updateEnv(fake.url) };

    const without = await fromEntry(entry, ["update", "--dry-run", "--json"], env);
    writeManifest();
    const planned = await fromEntry(entry, ["update", "--apply", "--dry-run", "--json"], env);
    const text = await fromEntry(entry, ["update", "--dry-run"], env);

    expect(JSON.parse(without.stdout) as UpdateDocument).toMatchObject({
      command: `bun add -g @r5n/ariadne@${NEWER_VERSION}`,
      userInstall: "absent",
    });
    expect(JSON.parse(planned.stdout) as UpdateDocument).toMatchObject({ userInstall: "planned" });
    expect(text.stdout).toContain(`Would run: bun add -g @r5n/ariadne@${NEWER_VERSION}`);
    expect(logOf(tools.managerLog)).toBeNull();
    expect(logOf(tools.ariLog)).toBeNull();
  });
});

describe("--apply in a terminal", () => {
  test("runs the manager once from the home directory and stops when no user install exists", async () => {
    const fake = serve(NEWER_VERSION);
    const tools = rig({ manager: "bun" });
    const entry = fixtureEntry(repo, STORES.bun ?? "", true);

    const result = await fromEntry(entry, ["update", "--apply"], { ...tools.env, ...updateEnv(fake.url) });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(logOf(tools.managerLog)).toBe(`${homeOf(repo)} add -g @r5n/ariadne@${NEWER_VERSION}\n`);
    expect(logOf(tools.ariLog)).toBeNull();
    expect(result.stdout).toContain(`Updated with: bun add -g @r5n/ariadne@${NEWER_VERSION}`);
  });

  test("continues with the new ari on PATH, not the running pnpm store entry, without --yes", async () => {
    const fake = serve(NEWER_VERSION);
    const tools = rig({ manager: "pnpm" });
    const entry = fixtureEntry(repo, STORES.pnpm ?? "", true);
    writeManifest();

    const result = await fromEntry(entry, ["update", "--apply"], { ...tools.env, ...updateEnv(fake.url) });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(logOf(tools.managerLog)).toBe(`${homeOf(repo)} add -g @r5n/ariadne@${NEWER_VERSION}\n`);
    expect(logOf(tools.ariLog)).toBe(`${homeOf(repo)} install --scope user\n`);
  });

  test("an unknown latest installs the latest tag and accepts the version that the new ari reports", async () => {
    const tools = rig({ installs: "100.1.0", manager: "npm" });
    const entry = fixtureEntry(repo, STORES.npm ?? "", true);
    writeManifest();

    const result = await fromEntry(entry, ["update", "--apply"], tools.env);

    expect(result.exitCode, result.stderr).toBe(0);
    expect(logOf(tools.managerLog)).toBe(`${homeOf(repo)} install -g @r5n/ariadne@latest\n`);
    expect(logOf(tools.ariLog)).toBe(`${homeOf(repo)} install --scope user\n`);
  });

  test("a failing manager stops the update with its command and exit code", async () => {
    const fake = serve(NEWER_VERSION);
    const tools = rig({ exitCode: MANAGER_FAILURE, manager: "bun" });
    const entry = fixtureEntry(repo, STORES.bun ?? "", true);
    writeManifest();

    const result = await fromEntry(entry, ["update", "--apply"], { ...tools.env, ...updateEnv(fake.url) });

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain(`'bun add -g @r5n/ariadne@${NEWER_VERSION}' exited ${MANAGER_FAILURE}`);
    expect(logOf(tools.ariLog)).toBeNull();
  });

  test("an ari on PATH that still reports the old version is not continued with", async () => {
    const fake = serve(NEWER_VERSION);
    const tools = rig({ installs: null, manager: "bun" });
    const entry = fixtureEntry(repo, STORES.bun ?? "", true);
    writeManifest();

    const result = await fromEntry(entry, ["update", "--apply"], { ...tools.env, ...updateEnv(fake.url) });

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain(`is Ariadne ${RUNNING_VERSION}, not the ${NEWER_VERSION} that was just installed`);
    expect(logOf(tools.ariLog)).toBeNull();
  });

  test("the running version as the newest release is up to date and runs nothing", async () => {
    const fake = serve(RUNNING_VERSION);
    const tools = rig({ manager: "bun" });
    const entry = fixtureEntry(repo, STORES.bun ?? "", true);
    writeManifest();

    const result = await fromEntry(entry, ["update", "--apply"], { ...tools.env, ...updateEnv(fake.url) });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain(`Ariadne ${RUNNING_VERSION} is up to date`);
    expect(logOf(tools.managerLog)).toBeNull();
    expect(logOf(tools.ariLog)).toBeNull();
  });
});

describe("the tags of the update steps", () => {
  function homeEnv(bin: string): Record<string, string> {
    mkdirSync(homeOf(repo), { recursive: true });
    return { HOME: homeOf(repo), PATH: bin };
  }

  async function tagOf(run: () => Promise<void>): Promise<string> {
    try {
      await run();
    } catch (error) {
      if (error instanceof Exit) return error._tag;
      throw error;
    }
    return "none";
  }

  test("a failing or missing manager is UpdateFailed", async () => {
    const tools = rig({ exitCode: MANAGER_FAILURE, manager: "bun" });
    const env = homeEnv(tools.bin);

    expect(await tagOf(() => runManager({ argv: ["bun", "add", "-g", "x"], cwd: homeOf(repo) }, env))).toBe(
      "UpdateFailed",
    );
    expect(await tagOf(() => runManager({ argv: ["yarn", "global", "add", "x"], cwd: homeOf(repo) }, env))).toBe(
      "UpdateFailed",
    );
    expect(logOf(tools.managerLog)).toBe(`${homeOf(repo)} add -g x\n`);
  });

  test("an ari that is missing, silent or old is UpdateNotOnPath, and a failing install is UpdateUserInstallFailed", async () => {
    const tools = rig({ manager: "bun" });
    const env = homeEnv(tools.bin);
    const empty = shimDirectory(repo, "empty-bin");

    expect(await tagOf(() => continueUserInstall(null, { ...env, PATH: empty }))).toBe("UpdateNotOnPath");
    expect(await tagOf(() => continueUserInstall(NEWER_VERSION, env))).toBe("UpdateNotOnPath");
    writeShim(empty, "ari", "exit 4");
    expect(await tagOf(() => continueUserInstall(null, { ...env, PATH: empty }))).toBe("UpdateNotOnPath");
    writeShim(empty, "ari", `if [ "$1" = "--version" ]; then echo "Ariadne ${NEWER_VERSION}"; exit 0; fi\nexit 5`);
    expect(await tagOf(() => continueUserInstall(NEWER_VERSION, { ...env, PATH: empty }))).toBe(
      "UpdateUserInstallFailed",
    );
    expect(await tagOf(() => continueUserInstall(RUNNING_VERSION, env))).toBe("none");
  });
});

describe("the install hints", () => {
  test("doctor names the detected manager when ari is not on PATH", async () => {
    await prepareInstallation(repo);
    const entry = fixtureEntry(repo, STORES.pnpm ?? "", false);

    const result = await fromEntry(entry, ["doctor", "--json"], {
      ...cliEnv(repo),
      PATH: installationPath(repo, false),
    });
    const checks = (JSON.parse(result.stdout) as { checks: { name: string; hint: string | null }[] }).checks;

    expect(checks.find((check) => check.name === "ari on PATH")?.hint).toBe("pnpm add -g @r5n/ariadne");
  });

  test("the install self-check names the detected manager when agents cannot start ari", async () => {
    await prepareInstallation(repo);
    const entry = fixtureEntry(repo, STORES.npm ?? "", false);

    const result = await fromEntry(entry, ["install", "--agent", "claude", "--hooks", "--json"], {
      ...cliEnv(repo),
      PATH: installationPath(repo, false),
    });
    const checks = (JSON.parse(result.stdout) as { checks: { name: string; ok: boolean; hint: string | null }[] })
      .checks;

    expect(checks.find((check) => check.name === "ari on PATH")).toMatchObject({
      hint: "Install ari globally (npm install -g @r5n/ariadne), then run 'ari install' again",
      ok: false,
    });
  });
});
