import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { Exit } from "@r5n/cli-core";
import { tempDirectoryFactory } from "@r5n/cli-core/testing";
import { caught, spawnAtlas, testContext, writeJson } from "../testing/helpers";
import { profiles } from "./profiles";

const USAGE_EXIT_CODE = 2;

const tempRoot = tempDirectoryFactory("atlas-profiles-");
const originalHome = process.env.HOME;
let tmpRoot: string;
let home: string;
let project: string;

beforeEach(() => {
  tmpRoot = tempRoot();
  home = join(tmpRoot, "home");
  project = join(tmpRoot, "repo");
  process.env.HOME = home;
});

afterEach(() => {
  if (originalHome === undefined) delete process.env.HOME;
  else process.env.HOME = originalHome;
});

function writeLayeredConfigs(): { globalPath: string; projectPath: string } {
  const globalPath = join(home, ".atlas", "config.json");
  const projectPath = join(project, ".atlas", "config.json");
  writeJson(globalPath, {
    defaults: { profiles: ["team"] },
    profiles: { "app:web": { vars: { APP: "global" } }, team: { description: "Team", vars: { TEAM: "r5n" } } },
  });
  writeJson(projectPath, {
    defaults: { exportFile: ".env.local", profiles: ["app:web"] },
    profiles: { "app:web": { description: "Web app", vars: { APP: "web" } } },
  });
  return { globalPath, projectPath };
}

describe("atlas profiles without a name", () => {
  test("writes the list document with the configs, defaults, export file and each profile's source", async () => {
    const { globalPath, projectPath } = writeLayeredConfigs();
    const nested = join(project, "apps", "web");
    mkdirSync(nested, { recursive: true });

    const result = await spawnAtlas(["profiles", "--json"], { cwd: nested, home });

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe("");
    expect(JSON.parse(result.stdout)).toEqual({
      defaults: { exportFile: join(project, ".env.local"), profiles: ["team", "app:web"] },
      globalPath,
      profiles: [
        { description: "Web app", layer: "project", name: "app:web", path: projectPath, shadows: globalPath },
        { description: "Team", layer: "global", name: "team", path: globalPath, shadows: null },
      ],
      projectPath,
    });
  });

  test("lists the profiles of the --cwd directory rather than the caller's", async () => {
    writeJson(join(project, ".atlas", "config.json"), {
      profiles: { "env:dev": { vars: { MODE: "dev" } }, "app:web": { vars: { APP: "web" } } },
    });

    const result = await spawnAtlas(["profiles", "--cwd", project, "--json"], { cwd: tmpRoot, home });

    expect(result.exitCode).toBe(0);
    const report = JSON.parse(result.stdout);
    expect(report.profiles.map((profile: { name: string }) => profile.name)).toEqual(["app:web", "env:dev"]);
    expect(report.globalPath).toBeNull();
    expect(report.projectPath).toBe(join(project, ".atlas", "config.json"));
  });

  test("prints the list as text and exits 0", async () => {
    writeJson(join(project, ".atlas", "config.json"), { profiles: { app: { description: "App" } } });

    const result = await spawnAtlas(["profiles"], { cwd: project, home });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("app - App (project)");
    expect(result.stdout).toContain(`Project config: ${join(project, ".atlas", "config.json")}`);
  });
});

describe("atlas profiles <profile>", () => {
  test("writes the show document for one profile", async () => {
    const { globalPath, projectPath } = writeLayeredConfigs();

    const result = await spawnAtlas(["profiles", "app:web", "--json"], { cwd: project, home });

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({
      layer: "project",
      name: "app:web",
      path: projectPath,
      profile: { description: "Web app", vars: { APP: "web" } },
      shadows: globalPath,
    });
  });

  test("shows a profile of the --cwd directory", async () => {
    const projectPath = join(project, ".atlas", "config.json");
    writeJson(projectPath, { profiles: { app: { vars: { APP: "web" } } } });

    const result = await spawnAtlas(["profiles", "app", "--cwd", project, "--json"], { cwd: tmpRoot, home });

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({ name: "app", path: projectPath });
  });

  test("writes one JSON error document for an unknown profile", async () => {
    writeJson(join(project, ".atlas", "config.json"), { profiles: {} });

    const result = await spawnAtlas(["profiles", "missing", "--json", "--cwd", project], { cwd: tmpRoot, home });

    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stdout)).toEqual({
      error: {
        _tag: "AtlasUnknownProfile",
        causes: [],
        exitCode: 1,
        hint: "Run 'atlas profiles'",
        message: "Unknown Atlas profile: missing",
      },
    });
  });

  test.each(["__proto__", "constructor", "toString"])(
    "rejects the inherited Object.prototype name %s",
    async (name) => {
      writeJson(join(project, ".atlas", "config.json"), { profiles: {} });
      const { ctx } = testContext(profiles, { args: { cwd: project }, positionals: { profile: name } });

      const error = await caught(profiles.run?.(ctx) ?? Promise.resolve());

      expect(error).toBeInstanceOf(Exit);
      expect((error as Exit)._tag).toBe("AtlasUnknownProfile");
      expect((error as Exit).message).toBe(`Unknown Atlas profile: ${name}`);
    },
  );
});

describe("atlas profiles --cwd", () => {
  test.each([{ argv: ["--cwd", "missing"] }, { argv: ["app", "--cwd", "missing"] }])(
    "refuses a --cwd that is not a directory instead of reporting an ancestor config: $argv",
    async ({ argv }) => {
      writeJson(join(project, ".atlas", "config.json"), { profiles: { app: {} } });

      const result = await spawnAtlas(["profiles", ...argv, "--json"], { cwd: project, home });

      expect(result.exitCode).toBe(USAGE_EXIT_CODE);
      expect(JSON.parse(result.stdout)).toEqual({
        error: {
          _tag: "UsageError",
          causes: [],
          exitCode: USAGE_EXIT_CODE,
          hint: "Usage: atlas profiles [profile] --cwd <dir>",
          message: `Working directory is not a directory: ${join(project, "missing")}`,
        },
      });
    },
  );
});
