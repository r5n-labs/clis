import { beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDirectoryFactory } from "@r5n/cli-core/testing";
import { spawnAtlas, writeJson } from "../testing/helpers";

const USAGE_EXIT_CODE = 2;
const PRIVATE_FILE_MODE = 0o600;
const PERMISSIONS_MASK = 0o777;
const WORLD_WRITABLE_FILE_MODE = 0o666;
const HIDDEN_WARNING = "are now hidden from";
const EMPTY_CONFIG = { defaults: { exportFile: ".env", profiles: [] }, profiles: {} };

const tempRoot = tempDirectoryFactory("atlas-init-");
let fixtureRoot: string;
let home: string;
let project: string;

beforeEach(() => {
  fixtureRoot = tempRoot();
  home = join(fixtureRoot, "home");
  project = join(fixtureRoot, "project");
  mkdirSync(home, { recursive: true });
  mkdirSync(project, { recursive: true });
});

function configIn(directory: string): string {
  return join(directory, ".atlas", "config.json");
}

function runAtlas(argv: readonly string[], cwd = project, homeDirectory = home) {
  return spawnAtlas(argv, { cwd, home: homeDirectory });
}

function expectEmptyPrivateConfig(path: string): void {
  expect(JSON.parse(readFileSync(path, "utf8"))).toEqual(EMPTY_CONFIG);
  expect(statSync(path).mode & PERMISSIONS_MASK).toBe(PRIVATE_FILE_MODE);
}

describe("atlas init", () => {
  test("writes an empty private project config and reports its path", async () => {
    const result = await runAtlas(["init", "--json"]);

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({ path: configIn(project) });
    expectEmptyPrivateConfig(configIn(project));
  });

  test("writes an empty private global config with --global", async () => {
    const result = await runAtlas(["init", "--global", "--json"]);

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({ path: configIn(home) });
    expectEmptyPrivateConfig(configIn(home));
  });

  test("rejects the removed --force as an unknown option and leaves the config intact", async () => {
    writeJson(configIn(project), { profiles: { app: { vars: { APP: "web" } } } });
    const before = readFileSync(configIn(project), "utf8");

    const result = await runAtlas(["init", "--force"]);

    expect(result.exitCode).toBe(USAGE_EXIT_CODE);
    expect(result.stderr).toContain("Unknown option: --force");
    expect(readFileSync(configIn(project), "utf8")).toBe(before);
  });

  test("refuses an existing config, names the file to delete and never mentions --force", async () => {
    writeJson(configIn(project), { profiles: { app: { vars: { APP: "web" } } } });
    const before = readFileSync(configIn(project), "utf8");

    const text = await runAtlas(["init"]);
    const json = await runAtlas(["init", "--json"]);

    expect(text.exitCode).toBe(1);
    expect(text.stderr).toContain(`Atlas config already exists: ${configIn(project)}`);
    expect(text.stderr).not.toContain("--force");
    expect(json.exitCode).toBe(1);
    const { error } = JSON.parse(json.stdout);
    expect(error).toMatchObject({
      _tag: "AtlasOutputExists",
      message: `Atlas config already exists: ${configIn(project)}`,
    });
    expect(error.hint).toContain(`Delete ${configIn(project)}`);
    expect(error.hint).not.toContain("--force");
    expect(readFileSync(configIn(project), "utf8")).toBe(before);
  });

  test("refuses a config symlink without changing the linked config", async () => {
    const target = join(fixtureRoot, "shared-config.json");
    writeFileSync(target, '{ "profiles": {} }\n');
    mkdirSync(join(project, ".atlas"));
    symlinkSync(target, configIn(project));

    const result = await runAtlas(["init"]);

    expect(result.exitCode).toBe(1);
    expect(readFileSync(target, "utf8")).toBe('{ "profiles": {} }\n');
  });
});

describe("atlas init below an ancestor config", () => {
  test.each([
    { name: "trusted", mode: PRIVATE_FILE_MODE },
    { name: "world-writable", mode: WORLD_WRITABLE_FILE_MODE },
  ])("writes its config and warns on stderr that the $name ancestor's profiles are hidden", async ({ mode }) => {
    const nested = join(project, "apps", "web");
    mkdirSync(nested, { recursive: true });
    writeJson(configIn(project), { profiles: { app: {} } });
    chmodSync(configIn(project), mode);

    const text = await runAtlas(["init"], nested);

    expect(text.exitCode).toBe(0);
    expect(text.stdout).toContain(`Created ${configIn(nested)}`);
    expect(text.stdout).not.toContain(HIDDEN_WARNING);
    expect(text.stderr).toContain(`Profiles in ${configIn(project)} ${HIDDEN_WARNING} ${nested} down`);
    expect(text.stderr.split(HIDDEN_WARNING)).toHaveLength(2);
    expectEmptyPrivateConfig(configIn(nested));
  });

  test("keeps stdout to the { path } document in JSON mode", async () => {
    const nested = join(project, "apps", "api");
    mkdirSync(nested, { recursive: true });
    writeJson(configIn(project), { profiles: { app: {} } });

    const result = await runAtlas(["init", "--json"], nested);

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({ path: configIn(nested) });
    expect(result.stderr).toContain(`Profiles in ${configIn(project)} ${HIDDEN_WARNING}`);
  });

  test("prints no warning in a tree without an ancestor config", async () => {
    const result = await runAtlas(["init"]);

    expect(result.exitCode).toBe(0);
    expect(result.stderr).not.toContain(HIDDEN_WARNING);
  });

  test("prints no warning in a subdirectory of HOME when only HOME holds a config", async () => {
    const work = join(home, "work");
    mkdirSync(work, { recursive: true });
    writeJson(configIn(home), { profiles: { team: {} } });

    const result = await runAtlas(["init"], work);

    expect(result.exitCode).toBe(0);
    expect(result.stderr).not.toContain(HIDDEN_WARNING);
    expectEmptyPrivateConfig(configIn(work));
  });

  test.each([
    { argv: ["init", "--global"], cwd: () => project },
    { argv: ["init"], cwd: () => join(fixtureRoot, "outer", "home") },
  ])("prints no warning for the global config with a config above HOME: $argv", async ({ argv, cwd }) => {
    const outerHome = join(fixtureRoot, "outer", "home");
    mkdirSync(outerHome, { recursive: true });
    writeJson(configIn(join(fixtureRoot, "outer")), { profiles: { shared: {} } });

    const result = await runAtlas(argv, cwd(), outerHome);

    expect(result.exitCode).toBe(0);
    expect(result.stderr).not.toContain(HIDDEN_WARNING);
    expectEmptyPrivateConfig(configIn(outerHome));
  });

  test("prints no warning when init is refused below an ancestor config", async () => {
    const nested = join(project, "apps", "web");
    writeJson(configIn(project), { profiles: { app: {} } });
    writeJson(configIn(nested), { profiles: {} });

    const result = await runAtlas(["init"], nested);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("Atlas config already exists");
    expect(result.stderr).not.toContain(HIDDEN_WARNING);
  });
});
