import { beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDirectoryFactory } from "@r5n/cli-core/testing";
import { spawnAtlas, writeJson } from "../testing/helpers";

type Suggestion = { command: string; reason: string };

const WORLD_WRITABLE_FILE_MODE = 0o666;
const SENTINEL = "atlas-sentinel-value-7d1e";
const SUGGESTED = "Suggested:";
const ONLY_PROFILES = ["atlas profiles"];

const tempRoot = tempDirectoryFactory("atlas-suggestions-");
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

async function suggestionsIn(cwd: string): Promise<Suggestion[]> {
  const result = await spawnAtlas(["--help", "--json"], { cwd, home });
  expect(result.exitCode).toBe(0);
  return (JSON.parse(result.stdout) as { suggestions: Suggestion[] }).suggestions;
}

async function commandsIn(cwd: string): Promise<string[]> {
  return (await suggestionsIn(cwd)).map((suggestion) => suggestion.command);
}

function suggestedSection(stdout: string): string {
  const start = stdout.indexOf(SUGGESTED);
  return start < 0 ? "" : stdout.slice(start, stdout.indexOf("Usage:", start));
}

describe("atlas help suggestions by state", () => {
  test("without any config suggests atlas init, then atlas init --global, also in text help", async () => {
    const suggestions = await suggestionsIn(project);
    const text = await spawnAtlas(["--help"], { cwd: project, home });

    expect(suggestions.map((suggestion) => suggestion.command)).toEqual(["atlas init", "atlas init --global"]);
    const section = suggestedSection(text.stdout);
    expect(section).toContain("atlas init ");
    expect(section).toContain("atlas init --global");
  });

  test("in the home directory without any config suggests only atlas init --global", async () => {
    expect(await commandsIn(home)).toEqual(["atlas init --global"]);
  });

  test("with a config but no profiles suggests atlas profiles and names the config to edit", async () => {
    writeJson(configIn(project), { profiles: {} });

    const suggestions = await suggestionsIn(project);

    expect(suggestions.map((suggestion) => suggestion.command)).toEqual(ONLY_PROFILES);
    expect(suggestions[0]?.reason).toContain(configIn(project));
  });

  test("with a default profile that no config defines suggests atlas profiles naming it", async () => {
    writeJson(configIn(project), { defaults: { profiles: ["ghost"] }, profiles: { app: {} } });

    const suggestions = await suggestionsIn(project);

    expect(suggestions.map((suggestion) => suggestion.command)).toEqual(ONLY_PROFILES);
    expect(suggestions[0]?.reason).toContain("ghost");
  });

  test("with default profiles suggests atlas run first, then a non-default profile and a missing export file", async () => {
    writeJson(configIn(project), {
      defaults: { exportFile: ".env.generated", profiles: ["team"] },
      profiles: { "env:prod": {}, "env:dev": {}, team: {} },
    });

    const suggestions = await suggestionsIn(project);

    expect(suggestions.map((suggestion) => suggestion.command)).toEqual([
      "atlas run <command>",
      "atlas run -p env:dev <command>",
      "atlas export",
    ]);
    expect(suggestions[0]?.reason).toContain("team");
    expect(suggestions[2]?.reason).toContain(join(project, ".env.generated"));
  });

  test("does not suggest atlas export when the export file is implicit or already exists", async () => {
    writeJson(configIn(project), { defaults: { profiles: ["team"] }, profiles: { team: {} } });
    expect(await commandsIn(project)).toEqual(["atlas run <command>"]);

    writeJson(configIn(project), {
      defaults: { exportFile: ".env.generated", profiles: ["team"] },
      profiles: { team: {} },
    });
    writeFileSync(join(project, ".env.generated"), "");
    expect(await commandsIn(project)).toEqual(["atlas run <command>"]);
  });

  test("without default profiles suggests the first profile by name, then atlas profiles", async () => {
    writeJson(configIn(project), { profiles: { zeta: {}, beta: {}, alpha: {}, gamma: {}, delta: {} } });

    const suggestions = await suggestionsIn(project);

    expect(suggestions.map((suggestion) => suggestion.command)).toEqual([
      "atlas run -p alpha <command>",
      "atlas profiles",
    ]);
    expect(suggestions[0]?.reason).toContain("alpha, beta, delta and 2 more");
  });

  test("quotes a profile name that the shell would split", async () => {
    writeJson(configIn(project), { profiles: { "my profile": {}, "z-last": {} } });

    expect((await commandsIn(project))[0]).toBe("atlas run -p 'my profile' <command>");
  });

  test("with only a global config with profiles and no defaults suggests atlas init third", async () => {
    writeJson(configIn(home), { profiles: { team: {} } });

    expect(await commandsIn(project)).toEqual(["atlas run -p team <command>", "atlas profiles", "atlas init"]);
  });

  test("keeps at most three suggestions", async () => {
    writeJson(configIn(home), {
      defaults: { exportFile: ".env.generated", profiles: ["team"] },
      profiles: { extra: {}, team: {} },
    });

    expect(await commandsIn(project)).toEqual(["atlas run <command>", "atlas run -p extra <command>", "atlas export"]);
  });

  test.each([
    { config: { profiles: {} } },
    { config: { profiles: { app: {} } } },
    { config: { defaults: { profiles: ["app"] }, profiles: { app: {} } } },
    { config: { defaults: { profiles: ["ghost"] }, profiles: { app: {} } } },
  ])("never suggests atlas init inside a subdirectory of a configured project: $config", async ({ config }) => {
    const nested = join(project, "apps", "web");
    mkdirSync(nested, { recursive: true });
    writeJson(configIn(home), { profiles: { team: {} } });
    writeJson(configIn(project), config);

    const commands = await commandsIn(nested);

    expect(commands.length).toBeGreaterThan(0);
    expect(commands.some((command) => command.startsWith("atlas init"))).toBe(false);
  });
});

describe("atlas help suggestions never fail the help or leak values", () => {
  test.each([
    {
      name: "world-writable",
      setup: () => {
        writeJson(configIn(project), { profiles: { app: {} } });
        chmodSync(configIn(project), WORLD_WRITABLE_FILE_MODE);
      },
    },
    { name: "malformed", setup: () => writeFileSync(configIn(project), "{not json") },
    { name: "invalid", setup: () => writeJson(configIn(project), { profiles: { app: { vars: [] } } }) },
  ])("suggests only atlas profiles for a $name project config", async ({ setup }) => {
    mkdirSync(join(project, ".atlas"), { recursive: true });
    setup();

    const text = await spawnAtlas(["--help"], { cwd: project, home });

    expect(await commandsIn(project)).toEqual(ONLY_PROFILES);
    expect(text.exitCode).toBe(0);
    expect(suggestedSection(text.stdout)).toContain("atlas profiles");
    expect(suggestedSection(text.stdout)).not.toContain("atlas init");
  });

  test("reads no env or secret file and prints no value", async () => {
    writeFileSync(join(project, "secret.txt"), SENTINEL);
    writeJson(configIn(project), {
      defaults: { profiles: ["app"] },
      profiles: {
        app: {
          envFiles: ["missing.env"],
          secrets: { TOKEN: { file: "secret.txt" }, KEY: { env: "ATLAS_TEST_UNSET_SECRET" } },
          vars: { VALUE: SENTINEL },
        },
      },
    });

    const json = await spawnAtlas(["--help", "--json"], { cwd: project, home });
    const text = await spawnAtlas(["--help"], { cwd: project, home });

    expect(json.exitCode).toBe(0);
    expect(text.exitCode).toBe(0);
    expect(JSON.parse(json.stdout).suggestions[0].command).toBe("atlas run <command>");
    for (const output of [json.stdout, json.stderr, text.stdout, text.stderr]) expect(output).not.toContain(SENTINEL);
  });

  test("gives identical JSON for the same state", async () => {
    writeJson(configIn(project), { defaults: { profiles: ["app"] }, profiles: { app: {}, other: {} } });

    const first = await spawnAtlas(["--help", "--json"], { cwd: project, home });
    const second = await spawnAtlas(["--help", "--json"], { cwd: project, home });

    expect(first.stdout).toBe(second.stdout);
  });

  test.each([[["export", "--help"]], [["export", "--help", "--json"]], [["--version"]], [["--version", "--json"]]])(
    "shows no suggestions for %j",
    async (argv) => {
      const result = await spawnAtlas(argv, { cwd: project, home });

      expect(result.exitCode).toBe(0);
      expect(result.stdout).not.toContain(SUGGESTED);
      expect(result.stdout).not.toContain("suggestions");
      expect(result.stdout).not.toContain("atlas init");
    },
  );
});
