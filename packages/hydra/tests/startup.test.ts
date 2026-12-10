import { describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDirectoryFactory } from "@r5n/cli-core/testing";
import { type RequestKind, requestKind, requestsJson } from "../src/startup";
import type { HydraConfig } from "../src/types";
import { CLI_PATH, EXECUTABLE_MODE, FAILURE, runHydra, SUCCESS, USAGE } from "./helpers/cli";

const URL = "https://github.com/acme/app";
const REFUSAL = "but no home was selected";
const SHIM = '#!/bin/sh\necho "$(basename "$0") $*" >> "$HYDRA_TEST_ROOT/tool-calls"\nexit 1\n';

const { HYDRA_HOME: _inheritedHome, ...baseEnv } = process.env;

const requests: { argv: string[]; kind: RequestKind }[] = [
  { argv: [], kind: "help" },
  { argv: ["--help"], kind: "help" },
  { argv: ["-h", "--version"], kind: "help" },
  { argv: ["-v", "-i"], kind: "help" },
  { argv: ["--"], kind: "help" },
  { argv: ["help", "remove"], kind: "help" },
  { argv: ["--", "help"], kind: "help" },
  { argv: ["remove", "--help"], kind: "help" },
  { argv: ["remove", "default", "build-1", "-h"], kind: "help" },
  { argv: ["profile", "--remove", "x", "--help"], kind: "help" },
  { argv: ["--", "stop", "--help"], kind: "help" },
  { argv: ["--help", "stop"], kind: "help" },
  { argv: ["--help", "profile"], kind: "help" },
  { argv: ["--help", "remove", "default"], kind: "help" },
  { argv: ["-h", "stop", "default", "build-1"], kind: "help" },
  { argv: ["--help", "--", "stop", "default"], kind: "help" },
  { argv: ["-h", "-i"], kind: "help" },
  { argv: ["-i", "-h", "true"], kind: "help" },
  { argv: ["create"], kind: "help" },
  { argv: ["create", "default", "2"], kind: "help" },
  { argv: ["reconcile", "--yes"], kind: "help" },
  { argv: ["service", "status"], kind: "help" },
  { argv: ["service", "print", "--daemon"], kind: "help" },
  { argv: ["profile", "list"], kind: "help" },
  { argv: ["profile", "default", "--remove"], kind: "help" },
  { argv: ["profile", "remove", "x", "--yes"], kind: "help" },
  { argv: ["alerts", "set", "discord"], kind: "help" },
  { argv: ["alerts", "test"], kind: "help" },
  { argv: ["bogus"], kind: "help" },
  { argv: ["--unknown", "status"], kind: "help" },
  { argv: ["service", "enable"], kind: "help" },
  { argv: ["service", "--json", "enable"], kind: "help" },
  { argv: ["doctor"], kind: "diagnose" },
  { argv: ["--", "doctor"], kind: "diagnose" },
  { argv: ["status"], kind: "read" },
  { argv: ["--", "status"], kind: "read" },
  { argv: ["--json", "status"], kind: "read" },
  { argv: ["status", "--json"], kind: "read" },
  { argv: ["logs", "build-1", "--lines", "5"], kind: "read" },
  { argv: ["profile"], kind: "read" },
  { argv: ["profile", "--json"], kind: "read" },
  { argv: ["profile", "x"], kind: "read" },
  { argv: ["profile", "x", "--bogus"], kind: "read" },
  { argv: ["service"], kind: "read" },
  { argv: ["service", "--json"], kind: "read" },
  { argv: ["service", "install", "--dry-run"], kind: "read" },
  { argv: ["service", "install", "-n", "--daemon", "--json"], kind: "read" },
  { argv: ["alerts"], kind: "read" },
  { argv: ["alerts", "--json"], kind: "read" },
  { argv: ["alerts", "--test"], kind: "read" },
  { argv: ["alerts", "--test", "--sink", "discord", "--json"], kind: "read" },
  { argv: ["--interactive"], kind: "write" },
  { argv: ["remove", "default", "-v", "-v"], kind: "write" },
  { argv: ["init", URL, "--force"], kind: "write" },
  { argv: ["start", "--create"], kind: "write" },
  { argv: ["cleanup", "--registrations", "--dry-run"], kind: "write" },
  { argv: ["profile", "x", "--default"], kind: "write" },
  { argv: ["profile", "--default", "x"], kind: "write" },
  { argv: ["profile", "x", "--remove", "--yes"], kind: "write" },
  { argv: ["profile", "--bogus", "x"], kind: "write" },
  { argv: ["profile", "x", "--", "--default"], kind: "read" },
  { argv: ["service", "install"], kind: "write" },
  { argv: ["service", "install", "--yes"], kind: "write" },
  { argv: ["service", "uninstall", "--dry-run"], kind: "write" },
  { argv: ["alerts", "discord", "--webhook-file", "/w"], kind: "write" },
  { argv: ["alerts", "command", "--argv", '["/bin/cat"]'], kind: "write" },
  { argv: ["alerts", "bogus"], kind: "write" },
  { argv: ["alerts", "--webhook-file", "/w"], kind: "write" },
  { argv: ["stop", "default", "status"], kind: "write" },
  { argv: ["stop", "--yes"], kind: "write" },
  { argv: ["--", "stop", "default", "build-1"], kind: "write" },
  { argv: ["stop", "default", "--", "--help"], kind: "write" },
];

describe("requestKind", () => {
  test.each(requests)("$argv is a $kind request", ({ argv, kind }) => {
    expect(requestKind(argv)).toBe(kind);
  });
});

const jsonRequests: { argv: string[]; json: boolean }[] = [
  { argv: ["status", "--json"], json: true },
  { argv: ["-j", "status"], json: true },
  { argv: ["status", "--json=true"], json: true },
  { argv: ["status", "-jg"], json: true },
  { argv: ["status", "-gj"], json: true },
  { argv: ["status", "--json=false"], json: false },
  { argv: ["status", "-g"], json: false },
  { argv: ["logs", "default", "--", "--json"], json: false },
];

describe("requestsJson", () => {
  test.each(jsonRequests)("$argv requests JSON: $json", ({ argv, json }) => {
    expect(requestsJson(argv)).toBe(json);
  });
});

const tempRoot = tempDirectoryFactory("hydra-startup-");

function besideAnotherHome() {
  const root = tempRoot();
  const user = join(root, "user");
  const bin = join(root, "bin");
  const fleet = join(root, "fleet");
  for (const directory of [join(user, ".hydra"), bin, join(fleet, ".hydra")]) mkdirSync(directory, { recursive: true });
  for (const tool of ["launchctl", "systemctl"]) writeFileSync(join(bin, tool), SHIM, { mode: EXECUTABLE_MODE });
  writeFileSync(join(fleet, ".hydra/config.json"), JSON.stringify({ profiles: {} }));
  const config: HydraConfig = {
    alerts: { command: { argv: ["/bin/cat"] } },
    defaultProfile: "x",
    profiles: {
      x: {
        directory: join(user, ".hydra/runners"),
        name: "runner",
        numberOfMachines: 1,
        os: "osx",
        provider: "github",
        url: URL,
      },
    },
  };
  const configPath = join(user, ".hydra/config.json");
  writeFileSync(configPath, JSON.stringify(config));
  const run = (argv: readonly string[]) =>
    runHydra(argv, {
      cwd: fleet,
      env: { ...baseEnv, HOME: user, HYDRA_TEST_ROOT: root, NO_COLOR: "1", PATH: `${bin}:${process.env.PATH}` },
    });
  return { configPath, fleet, root, run };
}

describe("requests beside another home", () => {
  test.each([
    { argv: ["profile"] },
    { argv: ["profile", "x"] },
    { argv: ["service"] },
    { argv: ["service", "install", "--dry-run"] },
    { argv: ["alerts"] },
    { argv: ["alerts", "--test"] },
  ])("$argv runs with only a warning", async ({ argv }) => {
    const f = besideAnotherHome();

    const result = await f.run(argv);

    expect(result.output).toContain(`Ignoring ${join(f.fleet, ".hydra")}`);
    expect(result.output).not.toContain(REFUSAL);
    if (argv[0] !== "service" || argv.length > 1) expect(result.exitCode).toBe(SUCCESS);
  });

  test.each([
    { argv: ["profile", "x", "--default"] },
    { argv: ["profile", "x", "--remove", "--yes"] },
    { argv: ["alerts", "discord", "--webhook-file", "/w"] },
    { argv: ["alerts", "command", "--argv", '["/bin/cat"]'] },
    { argv: ["service", "install", "--yes"] },
    { argv: ["service", "uninstall", "--yes"] },
  ])("$argv is refused unless a home is selected", async ({ argv }) => {
    const f = besideAnotherHome();
    const original = readFileSync(f.configPath, "utf8");

    const result = await f.run(argv);

    expect(result.exitCode).toBe(FAILURE);
    expect(result.output).toContain(REFUSAL);
    expect(readFileSync(f.configPath, "utf8")).toBe(original);
  });

  test.each([
    { argv: ["create"], message: '"hydra create" was removed' },
    { argv: ["bogus"], message: "Unknown command" },
    { argv: ["service", "enable"], message: "Unknown command" },
  ])("$argv exits 2 with the core usage error", async ({ argv, message }) => {
    const f = besideAnotherHome();

    const result = await f.run(argv);

    expect(result.exitCode).toBe(USAGE);
    expect(result.output).toContain(message);
    expect(result.output).not.toContain(REFUSAL);
  });
});

describe("startup failures", () => {
  test.each(["--json", "--json=true", "-jg"])(
    "an unreadable config.json with %s writes one JSON error",
    async (flag) => {
      const root = tempRoot();
      mkdirSync(join(root, ".hydra"));
      writeFileSync(join(root, ".hydra/config.json"), "{bad");
      const proc = Bun.spawn([process.execPath, CLI_PATH, "--home", join(root, ".hydra"), "status", flag], {
        cwd: root,
        env: { ...process.env, HOME: root },
        stderr: "pipe",
        stdout: "pipe",
      });
      const [exitCode, stdout] = await Promise.all([proc.exited, new Response(proc.stdout).text()]);

      expect(exitCode).toBe(FAILURE);
      expect(JSON.parse(stdout)).toMatchObject({ error: { exitCode: FAILURE } });
    },
  );

  test.each([
    { argv: ["create", "--json"], tag: "RetiredCommand" },
    { argv: ["bogus", "--json"], tag: "UsageError" },
    { argv: ["service", "enable", "--json"], tag: "UsageError" },
  ])("$argv exits 2 with an unreadable config.json", async ({ argv, tag }) => {
    const root = tempRoot();
    mkdirSync(join(root, ".hydra"));
    writeFileSync(join(root, ".hydra/config.json"), "{bad");

    const result = await runHydra(["--home", join(root, ".hydra"), ...argv], {
      cwd: root,
      env: { ...baseEnv, HOME: root },
    });

    expect(result.exitCode).toBe(USAGE);
    expect(JSON.parse(result.stdout).error._tag).toBe(tag);
  });
});
