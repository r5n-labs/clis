import { describe, expect, test } from "bun:test";
import { mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { runProcess, tempDirectoryFactory } from "@r5n/cli-core/testing";
import { CLI_ENTRY, cliEnv, writeJson } from "../testing/helpers";

const PRIVATE_FILE_MODE = 0o600;
const PERMISSIONS_MASK = 0o777;
const PROCESS_TIMEOUT_MS = 20_000;
const FAULT_ENV = "ATLAS_TEST_FILE_FAULT";
const EMPTY_CONFIG = { defaults: { exportFile: ".env", profiles: [] }, profiles: {} };
const EXPORT_CONFIG = {
  defaults: { exportFile: ".env.generated", profiles: ["app:web"] },
  profiles: { "app:web": { vars: { APP: "web" } } },
};

type Fault = "none" | "vanishedTemporaryFile" | "lockedTemporaryFile";

const INJECTION = `
  import { mock } from "bun:test";
  const real = { ...(await import("node:fs/promises")) };
  const fault = process.env.${FAULT_ENV};
  const isTemporaryFile = (path) => /\\.[0-9a-f]{8}-[0-9a-f-]{27}\\.tmp$/.test(String(path));
  mock.module("node:fs/promises", () => ({
    ...real,
    link: async (existing, created) => {
      await real.link(existing, created);
      if (fault === "vanishedTemporaryFile" && isTemporaryFile(existing)) await real.rm(existing);
    },
    rm: async (path, options) => {
      if (fault === "lockedTemporaryFile" && isTemporaryFile(path)) {
        throw Object.assign(new Error("resource busy or locked"), { code: "EBUSY" });
      }
      return await real.rm(path, options);
    },
  }));
  process.argv = [process.execPath, process.env.ATLAS_TEST_ENTRY, ...JSON.parse(process.env.ATLAS_TEST_ARGV)];
  await import(process.env.ATLAS_TEST_ENTRY);
`;

const tempRoot = tempDirectoryFactory("atlas-file-output-");

type Scenario = {
  argv: string[];
  cwd: string;
  expectedKeys: string[];
  expectedOutput: unknown;
  output: string;
  parseOutput: (raw: string) => unknown;
  setup: () => void;
};

function initScenario(root: string): Scenario {
  const project = join(root, "project");
  return {
    argv: ["init", "--json"],
    cwd: project,
    expectedKeys: ["path"],
    expectedOutput: EMPTY_CONFIG,
    output: join(project, ".atlas", "config.json"),
    parseOutput: (raw) => JSON.parse(raw),
    setup: () => mkdirSync(project, { recursive: true }),
  };
}

function exportScenario(root: string): Scenario {
  const project = join(root, "project");
  return {
    argv: ["export", "--json"],
    cwd: project,
    expectedKeys: ["keys", "path", "profiles"],
    expectedOutput: "APP=web\n",
    output: join(project, ".env.generated"),
    parseOutput: (raw) => raw,
    setup: () => writeJson(join(project, ".atlas", "config.json"), EXPORT_CONFIG),
  };
}

async function runAtlasWithFault(scenario: Scenario, root: string, fault: Fault) {
  return await runProcess([process.execPath, "--no-env-file", "--eval", INJECTION], {
    cwd: scenario.cwd,
    env: {
      ...cliEnv(join(root, "home")),
      ATLAS_TEST_ARGV: JSON.stringify(scenario.argv),
      ATLAS_TEST_ENTRY: CLI_ENTRY,
      [FAULT_ENV]: fault,
    },
    timeoutMs: PROCESS_TIMEOUT_MS,
  });
}

describe("writePrivateFile", () => {
  test.each([
    { command: "init", fault: "none", scenario: initScenario },
    { command: "init", fault: "vanishedTemporaryFile", scenario: initScenario },
    { command: "init", fault: "lockedTemporaryFile", scenario: initScenario },
    { command: "export", fault: "none", scenario: exportScenario },
    { command: "export", fault: "vanishedTemporaryFile", scenario: exportScenario },
    { command: "export", fault: "lockedTemporaryFile", scenario: exportScenario },
  ] as const)("atlas $command reports success once the file is published ($fault)", async ({ fault, scenario }) => {
    const root = tempRoot();
    const plan = scenario(root);
    plan.setup();

    const result = await runAtlasWithFault(plan, root, fault);

    expect(result.exitCode).toBe(0);
    const report = JSON.parse(result.stdout);
    expect(Object.keys(report).sort()).toEqual(plan.expectedKeys);
    expect(report.path).toBe(plan.output);
    expect(plan.parseOutput(readFileSync(plan.output, "utf8"))).toEqual(plan.expectedOutput);
    expect(statSync(plan.output).mode & PERMISSIONS_MASK).toBe(PRIVATE_FILE_MODE);
  });

  test("a vanished temporary file leaves only the published file in the directory", async () => {
    const root = tempRoot();
    const plan = exportScenario(root);
    plan.setup();

    const result = await runAtlasWithFault(plan, root, "vanishedTemporaryFile");

    expect(result.exitCode).toBe(0);
    expect(readdirSync(dirname(plan.output)).sort()).toEqual([".atlas", ".env.generated"]);
  });
});
