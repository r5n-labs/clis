import { beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDirectoryFactory } from "@r5n/cli-core/testing";
import { runHydra } from "./helpers/cli";

let fixture: string;
let configPath: string;
let workspaceMarker: string;

const tempRoot = tempDirectoryFactory("hydra-mutating-options-");

beforeEach(() => {
  fixture = tempRoot();
  mkdirSync(join(fixture, ".hydra"));
  configPath = join(fixture, ".hydra", "config.json");
  mkdirSync(join(fixture, "runner-1", "_work"), { recursive: true });
  workspaceMarker = join(fixture, "runner-1", "_work", "checkout.txt");
  writeFileSync(workspaceMarker, "preserve checkout");
});

describe("Hydra mutating command option validation", () => {
  test.each([
    { argv: ["legacy", "create", "--dry-run"], exitCode: 2, existingRunner: true, output: "Unknown option: --dry-run" },
    { argv: ["legacy", "remove", "--dry-rum"], exitCode: 2, existingRunner: true, output: "Unknown option: --dry-rum" },
    { argv: ["legacy", "start", "--dry-rum"], exitCode: 2, existingRunner: false, output: "Unknown option: --dry-rum" },
    { argv: ["legacy", "halt", "--dry-rum"], exitCode: 2, existingRunner: false, output: "Unknown option: --dry-rum" },
    {
      argv: ["legacy", "update", "--dry-run"],
      exitCode: 2,
      existingRunner: false,
      output: "Unknown option: --dry-run",
    },
    {
      argv: ["legacy", "init", "https://github.com/owner/repo", "--force", "--gloabl"],
      exitCode: 2,
      existingRunner: false,
      output: "Unknown option: --gloabl",
    },
    {
      argv: ["legacy", "profile", "default", "other", "--dry-run"],
      exitCode: 2,
      existingRunner: false,
      output: "Unknown option: --dry-run",
    },
    {
      argv: ["legacy", "profile", "remove", "other", "--froce"],
      exitCode: 2,
      existingRunner: false,
      output: "Unknown option: --froce",
    },
    {
      argv: ["legacy", "cleanup", "--work", "--yes", "--dry-rum"],
      exitCode: 2,
      existingRunner: true,
      output: "Unknown option: --dry-rum",
    },
    {
      argv: ["legacy", "cleanup", "--work"],
      exitCode: 2,
      existingRunner: true,
      output: "Clearing workspaces requires confirmation",
    },
    {
      argv: ["legacy", "cleanup", "--work"],
      exitCode: 2,
      existingRunner: true,
      output: "Pass --yes to clear them, or --dry-run to preview what would be removed",
    },
    {
      argv: ["legacy", "cleanup", "--work", "--json"],
      exitCode: 2,
      existingRunner: true,
      output: '"_tag": "UsageError"',
    },
    {
      argv: ["legacy", "cleanup", "--work", "--yes", "--dry-run"],
      exitCode: 0,
      existingRunner: true,
      output: "would remove 1 item(s)",
    },
  ])("leaves runner state untouched for %j", async ({ argv, exitCode: expectedExitCode, existingRunner, output }) => {
    const profile = {
      directory: join(fixture, ".hydra", "runners"),
      name: "runner",
      numberOfMachines: 1,
      os: "osx",
      provider: "github",
      url: "https://github.com/owner/repo",
    };
    const runners = existingRunner
      ? [
          {
            id: "runner-1",
            directory: join(fixture, "runner-1"),
            profile: "default",
            provider: "github",
            url: profile.url,
          },
        ]
      : [];
    const original = JSON.stringify({
      defaultProfile: "default",
      profiles: { default: profile, other: profile },
      runners,
    });
    writeFileSync(configPath, original);

    const { exitCode, stderr, stdout } = await runHydra(argv, {
      cwd: fixture,
      env: { ...process.env, HOME: join(fixture, "user"), HYDRA_HOME: join(fixture, ".hydra") },
    });
    expect(exitCode).toBe(expectedExitCode);
    expect(stdout + stderr).toContain(output);
    expect(readFileSync(configPath, "utf8")).toBe(original);
    expect(existsSync(workspaceMarker)).toBe(true);
    expect(existsSync(profile.directory)).toBe(false);
    expect(existsSync(join(fixture, ".hydra", "shared"))).toBe(false);
  });
});
