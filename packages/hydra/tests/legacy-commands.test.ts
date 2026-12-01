import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { MIGRATING_URL } from "../src/legacy/deprecation";

const CLI_PATH = resolve(import.meta.dir, "../src/cli.ts");
const SUCCESS = 0;
const FAILURE = 1;
const DEPRECATION = "Profiles are deprecated: pools run each job in a fresh guest that Hydra destroys afterwards";
const DAMAGED_CONFIG = "{broken";
const roots: string[] = [];

const { HYDRA_HOME: _inheritedHome, ...baseEnv } = process.env;

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { force: true, recursive: true });
});

function fixture(config?: string) {
  const root = mkdtempSync(join(tmpdir(), "hydra-legacy-commands-"));
  roots.push(root);
  const home = join(root, "home");
  mkdirSync(home);
  if (config !== undefined) writeFileSync(join(home, "config.json"), config);
  return { home, root };
}

async function hydra(f: ReturnType<typeof fixture>, argv: readonly string[]) {
  const proc = Bun.spawn([process.execPath, CLI_PATH, ...argv], {
    cwd: f.root,
    env: { ...baseEnv, HOME: f.root, HYDRA_HOME: f.home, NO_COLOR: "1" },
    stderr: "pipe",
    stdin: "ignore",
    stdout: "pipe",
  });
  const [exitCode, stdout, stderr] = await Promise.all([
    proc.exited,
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  return { exitCode, output: stdout + stderr };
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
    const inventory = await hydra(f, ["legacy", "inventory"]);

    for (const result of [status, profiles]) {
      expect(result.exitCode).toBe(FAILURE);
      expect(result.output).toContain(DEPRECATION);
      expect(result.output).toContain(`Move this fleet to pools: ${MIGRATING_URL}`);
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
