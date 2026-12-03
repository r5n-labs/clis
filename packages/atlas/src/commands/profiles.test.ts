import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { Exit } from "@r5n/cli-core";
import { tempDirectoryFactory } from "@r5n/cli-core/testing";
import { caught, spawnAtlas, stateConfig, testContext, writeJson } from "../testing/helpers";
import { profilesList, profilesShow } from "./profiles";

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

describe("atlas profiles list", () => {
  test("reports the discovered configs, defaults, export file and each profile's source", async () => {
    const nested = join(project, "apps", "web");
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
    mkdirSync(nested, { recursive: true });
    const { ctx, results } = testContext(profilesList, {
      args: { cwd: nested },
      config: stateConfig(tmpRoot),
      json: true,
      positionals: {},
    });

    await profilesList.run?.(ctx);

    expect(results).toEqual([
      {
        defaults: { exportFile: join(project, ".env.local"), profiles: ["team", "app:web"] },
        globalPath,
        profiles: [
          { description: "Web app", layer: "project", name: "app:web", path: projectPath, shadows: globalPath },
          { description: "Team", layer: "global", name: "team", path: globalPath, shadows: null },
        ],
        projectPath,
      },
    ]);
  });

  test("writes the report as one JSON document through the CLI", async () => {
    writeJson(join(project, ".atlas", "config.json"), {
      profiles: { "env:dev": { vars: { MODE: "dev" } }, "app:web": { vars: { APP: "web" } } },
    });

    const result = await spawnAtlas(["profiles", "list", "--json"], { cwd: project, home });

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe("");
    const report = JSON.parse(result.stdout);
    expect(report.profiles.map((profile: { name: string }) => profile.name)).toEqual(["app:web", "env:dev"]);
    expect(report.globalPath).toBeNull();
    expect(report.projectPath).toBe(join(project, ".atlas", "config.json"));
  });

  test.each([{ argv: ["list", "--cwd", "missing"] }, { argv: ["show", "app", "--cwd", "missing"] }])(
    "refuses a missing --cwd instead of reporting an ancestor config: $argv",
    async ({ argv }) => {
      writeJson(join(project, ".atlas", "config.json"), { profiles: { app: {} } });

      const result = await spawnAtlas(["profiles", ...argv, "--json"], { cwd: project, home });

      expect(result.exitCode).toBe(USAGE_EXIT_CODE);
      expect(JSON.parse(result.stdout)).toEqual({
        error: {
          _tag: "UsageError",
          causes: [],
          exitCode: USAGE_EXIT_CODE,
          hint: "Usage: atlas profiles <list|show> --cwd <dir>",
          message: `Working directory is not a directory: ${join(project, "missing")}`,
        },
      });
    },
  );
});

describe("atlas profiles show", () => {
  test("reports the profile with its source", async () => {
    const projectPath = join(project, ".atlas", "config.json");
    writeJson(projectPath, { profiles: { "app:web": { description: "Web app", vars: { APP: "web" } } } });
    const { ctx, results } = testContext(profilesShow, {
      args: { cwd: project },
      config: stateConfig(tmpRoot),
      json: true,
      positionals: { profile: "app:web" },
    });

    await profilesShow.run?.(ctx);

    expect(results).toEqual([
      {
        layer: "project",
        name: "app:web",
        path: projectPath,
        profile: { description: "Web app", vars: { APP: "web" } },
        shadows: null,
      },
    ]);
  });

  test.each(["__proto__", "constructor", "toString"])(
    "rejects the inherited Object.prototype name %s",
    async (name) => {
      writeJson(join(project, ".atlas", "config.json"), { profiles: {} });
      const { ctx } = testContext(profilesShow, {
        args: { cwd: project },
        config: stateConfig(tmpRoot),
        positionals: { profile: name },
      });

      const error = await caught(profilesShow.run?.(ctx) ?? Promise.resolve());

      expect(error).toBeInstanceOf(Exit);
      expect((error as Exit).message).toBe(`Unknown Atlas profile: ${name}`);
    },
  );

  test("writes one JSON error document to stdout for an unknown profile", async () => {
    writeJson(join(project, ".atlas", "config.json"), { profiles: {} });

    const result = await spawnAtlas(["profiles", "show", "missing", "--json", "--cwd", project], {
      cwd: tmpRoot,
      home,
    });

    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stdout)).toEqual({
      error: {
        _tag: "Exit",
        causes: [],
        exitCode: 1,
        hint: "Run 'atlas profiles list'",
        message: "Unknown Atlas profile: missing",
      },
    });
  });
});
