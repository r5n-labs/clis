import { describe, expect, test } from "bun:test";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDirectoryFactory } from "@r5n/cli-core/testing";
import { MIGRATING_URL } from "../src/legacy/deprecation";
import { FAILURE, hydraEnv, runHydra, SUCCESS } from "./helpers/cli";

const DEPRECATION = "Profiles are deprecated: pools run each job in a fresh guest that Hydra destroys afterwards";
const DAMAGED_CONFIG = "{broken";

const tempRoot = tempDirectoryFactory("hydra-legacy-commands-");

function fixture(config?: string) {
  const root = tempRoot();
  const home = join(root, "home");
  mkdirSync(home);
  if (config !== undefined) writeFileSync(join(home, "config.json"), config);
  return { home, root };
}

async function hydra(f: ReturnType<typeof fixture>, argv: readonly string[]) {
  return runHydra(argv, { cwd: f.root, env: hydraEnv(f.root, { HOME: f.root }) });
}

describe("0.x commands under hydra legacy", () => {
  test.each([
    { argv: ["init", "https://github.com/acme/app"], command: "init", moved: "legacy init" },
    { argv: ["create", "default", "2"], command: "create", moved: "legacy create" },
    { argv: ["start", "default"], command: "start", moved: "legacy start" },
    { argv: ["stop", "default", "runner-1"], command: "stop", moved: "legacy halt" },
    { argv: ["status", "--github"], command: "status", moved: "legacy status" },
    { argv: ["reconcile", "--yes"], command: "reconcile", moved: "legacy reconcile" },
    { argv: ["logs", "runner-1"], command: "logs", moved: "legacy logs" },
    { argv: ["cleanup", "--work", "--yes"], command: "cleanup", moved: "legacy cleanup" },
    { argv: ["update"], command: "update", moved: "legacy update" },
    { argv: ["remove", "default"], command: "remove", moved: "legacy remove" },
    { argv: ["profile", "remove", "default", "--yes"], command: "profile", moved: "legacy profile" },
    { argv: ["--home", "/srv/elsewhere", "stop", "--help"], command: "stop", moved: "legacy halt" },
    { argv: ["help", "status"], command: "status", moved: "legacy status" },
  ])("hydra $argv names its new path and touches nothing", async ({ argv, command, moved }) => {
    const f = fixture(DAMAGED_CONFIG);

    const result = await hydra(f, argv);

    expect(result.exitCode).toBe(FAILURE);
    expect(result.output).toContain(`hydra ${command} is now hydra ${moved}`);
    expect(result.output).toContain(`Run hydra ${moved} --help for its options. Move this fleet to pools`);
    expect(result.output).not.toContain("Cannot read config at");
    expect(readFileSync(join(f.home, "config.json"), "utf8")).toBe(DAMAGED_CONFIG);
    expect(readdirSync(f.home)).toEqual(["config.json"]);
  });

  test("the profile commands warn that profiles are deprecated, and the retirement steps do not", async () => {
    const f = fixture(JSON.stringify({ profiles: {}, runners: [] }));

    const status = await hydra(f, ["legacy", "status"]);
    const profiles = await hydra(f, ["legacy", "profile", "list"]);
    const reconcile = await hydra(f, ["legacy", "reconcile"]);
    const cleanup = await hydra(f, ["legacy", "cleanup"]);
    const remove = await hydra(f, ["legacy", "remove"]);
    const inventory = await hydra(f, ["legacy", "inventory"]);

    for (const result of [status, profiles, reconcile, cleanup, remove]) {
      expect(result.exitCode).toBe(FAILURE);
      expect(result.output).toContain(DEPRECATION);
      expect(result.output).toContain(`Move this fleet to pools: ${MIGRATING_URL}`);
      expect(result.output).toContain("No profiles configured");
      expect(result.output).toContain("Run hydra legacy init to set up a profile");
    }
    expect(inventory.exitCode).toBe(FAILURE);
    expect(inventory.output).toContain("No profiles configured");
    expect(inventory.output).not.toContain(DEPRECATION);
  });

  test("help leads with pools and keeps the 0.x commands under legacy", async () => {
    const f = fixture();

    const root = await hydra(f, ["--help"]);
    const legacy = await hydra(f, ["legacy", "--help"]);

    expect(root.exitCode).toBe(SUCCESS);
    const commands = [...root.output.matchAll(/^ {2}([a-z-]+) {2,}/gm)].map((match) => match[1]);
    expect(commands[0]).toBe("pool");
    expect(commands).toContain("legacy");
    for (const name of ["init", "create", "start", "stop", "status", "reconcile", "logs", "update", "remove"]) {
      expect(commands).not.toContain(name);
    }
    const subcommands = [...legacy.output.matchAll(/^ {2}([a-z-]+) {2,}/gm)].map((match) => match[1]);
    expect(subcommands).toEqual([
      "init",
      "create",
      "start",
      "halt",
      "status",
      "reconcile",
      "logs",
      "cleanup",
      "update",
      "remove",
      "profile",
      "inventory",
      "drain",
      "stop",
      "deregister",
      "wipe",
    ]);
  });
});
