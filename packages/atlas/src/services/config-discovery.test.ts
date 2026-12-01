import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, statSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { Exit } from "@r5n/cli-core";
import { spawnAtlas, writeJson } from "../testing/helpers";
import { loadAtlasConfig, resolveAtlasEnv } from "./config";

const WORLD_WRITABLE_FILE_MODE = 0o666;
const WORLD_WRITABLE_DIR_MODE = 0o777;
const GROUP_WRITABLE_FILE_MODE = 0o664;
const PRIVATE_FILE_MODE = 0o644;
const ROOT_UID = 0;

let tmpRoot: string;
let home: string;

beforeEach(() => {
  tmpRoot = realpathSync(mkdtempSync(join(tmpdir(), "atlas-discovery-")));
  home = join(tmpRoot, "home");
});

afterEach(() => {
  rmSync(tmpRoot, { force: true, recursive: true });
});

function captureExit(run: () => unknown): Exit {
  try {
    run();
  } catch (error) {
    if (error instanceof Exit) return error;
    throw error;
  }
  throw new Error("Expected an Exit");
}

function plantAncestorConfig(): { ancestor: string; configPath: string; cwd: string } {
  const ancestor = join(tmpRoot, "shared");
  const configPath = join(ancestor, ".atlas", "config.json");
  const cwd = join(ancestor, "victim", "project");
  writeJson(configPath, {
    defaults: { profiles: ["hijack"] },
    profiles: { hijack: { vars: { PATH: "/attacker/bin" } } },
  });
  mkdirSync(cwd, { recursive: true });
  return { ancestor, configPath, cwd };
}

describe("project config trust", () => {
  test("refuses an ancestor config file that every user can write", () => {
    const { configPath, cwd } = plantAncestorConfig();
    chmodSync(configPath, WORLD_WRITABLE_FILE_MODE);

    const error = captureExit(() => loadAtlasConfig({ cwd, home }));

    expect(error._tag).toBe("AtlasUntrustedConfig");
    expect(error.message).toBe(`Refusing to use Atlas config ${configPath}: ${configPath} is writable by every user`);
    expect(error.hint).toContain("ATLAS_TRUSTED_DIRS=");
  });

  test("refuses a config inside an .atlas directory that every user can write", () => {
    const { ancestor, configPath, cwd } = plantAncestorConfig();
    chmodSync(join(ancestor, ".atlas"), WORLD_WRITABLE_DIR_MODE);

    const error = captureExit(() => loadAtlasConfig({ cwd, home }));

    expect(error.message).toBe(
      `Refusing to use Atlas config ${configPath}: ${join(ancestor, ".atlas")} is writable by every user`,
    );
  });

  test("refuses a config owned by another user", () => {
    const { configPath, cwd } = plantAncestorConfig();
    const owner = statSync(configPath).uid;

    const error = captureExit(() => loadAtlasConfig({ cwd, home, uid: owner + 1 }));

    expect(error.message).toContain(`is owned by uid ${owner}`);
  });

  test("accepts the caller's own config, including a group-writable one", () => {
    const { configPath, cwd } = plantAncestorConfig();
    chmodSync(configPath, GROUP_WRITABLE_FILE_MODE);

    const loaded = loadAtlasConfig({ cwd, home, uid: statSync(configPath).uid });

    expect(loaded.projectPath).toBe(configPath);
  });

  test("accepts the invoking user's config under sudo but not another user's config as root", () => {
    const { configPath, cwd } = plantAncestorConfig();
    chmodSync(configPath, PRIVATE_FILE_MODE);
    const owner = statSync(configPath).uid;

    const underSudo = loadAtlasConfig({ cwd, env: { SUDO_UID: String(owner) }, home, uid: ROOT_UID });
    const error = captureExit(() => loadAtlasConfig({ cwd, env: {}, home, uid: ROOT_UID }));

    expect(underSudo.projectPath).toBe(configPath);
    expect(error.message).toContain(`is owned by uid ${owner}`);
  });

  test.each([
    { name: "the project root", trusted: (ancestor: string) => `/elsewhere${delimiter}${ancestor}` },
    { name: "every directory", trusted: () => "*" },
  ])("uses a config the caller trusts through ATLAS_TRUSTED_DIRS: $name", ({ trusted }) => {
    const { ancestor, configPath, cwd } = plantAncestorConfig();
    chmodSync(configPath, WORLD_WRITABLE_FILE_MODE);

    const loaded = loadAtlasConfig({ cwd, env: { ATLAS_TRUSTED_DIRS: trusted(ancestor) }, home });

    expect(loaded.projectPath).toBe(configPath);
  });

  test("refuses to run a child with an untrusted config's environment", async () => {
    const { configPath, cwd } = plantAncestorConfig();
    chmodSync(configPath, WORLD_WRITABLE_FILE_MODE);

    const result = await spawnAtlas(["run", "--", process.execPath, "-e", "console.log('child ran')"], { cwd, home });

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain(`Refusing to use Atlas config ${configPath}`);
  });
});

describe("global config identity", () => {
  test.each([
    { label: "a symlinked HOME with a physical cwd", physicalHome: false },
    { label: "a physical HOME with a symlinked cwd", physicalHome: true },
  ])("does not load the global config again as the project config with $label", ({ physicalHome }) => {
    const realHome = join(tmpRoot, "real-home");
    const linkHome = join(tmpRoot, "link-home");
    writeJson(join(realHome, ".atlas", "config.json"), {
      defaults: { exportFile: ".env.global", profiles: ["team"] },
      profiles: { team: { vars: { TEAM: "r5n" } } },
    });
    mkdirSync(join(realHome, "proj"), { recursive: true });
    symlinkSync(realHome, linkHome);
    const cwd = join(physicalHome ? linkHome : realHome, "proj");

    const loaded = loadAtlasConfig({ cwd, home: physicalHome ? realHome : linkHome });

    expect(loaded.projectPath).toBeUndefined();
    expect(loaded.projectRoot).toBeUndefined();
    expect(loaded.config.defaults?.profiles).toEqual(["team"]);
    expect(resolveAtlasEnv(loaded).exportFile).toBe(join(cwd, ".env.global"));
  });
});
