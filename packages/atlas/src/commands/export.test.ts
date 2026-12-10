import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { type FileHandle, open } from "node:fs/promises";
import { join } from "node:path";
import { Exit, UsageError } from "@r5n/cli-core";
import { tempDirectoryFactory } from "@r5n/cli-core/testing";
import { caught, spawnAtlas, testContext, writeJson } from "../testing/helpers";
import { exportEnv } from "./export";

const PRIVATE_FILE_MODE = 0o600;
const PUBLIC_FILE_MODE = 0o644;
const PERMISSIONS_MASK = 0o777;
const RESTRICTIVE_UMASK = 0o777;
const USAGE_EXIT_CODE = 2;
const WEB_CONFIG = {
  defaults: { exportFile: ".env.generated", profiles: ["app:web"] },
  profiles: { "app:web": { vars: { APP: "web" } } },
};

const tempRoot = tempDirectoryFactory("atlas-export-");
const originalHome = process.env.HOME;
let tmpRoot: string;
let project: string;

beforeEach(() => {
  tmpRoot = tempRoot();
  project = join(tmpRoot, "repo");
  process.env.HOME = join(tmpRoot, "home");
});

afterEach(() => {
  if (originalHome === undefined) delete process.env.HOME;
  else process.env.HOME = originalHome;
});

function writeConfig(config: unknown = WEB_CONFIG): void {
  writeJson(join(project, ".atlas", "config.json"), config);
}

async function failChmod(): Promise<() => void> {
  const probe = await open(join(tmpRoot, "probe"), "w");
  const prototype = Object.getPrototypeOf(probe) as { chmod: FileHandle["chmod"] };
  await probe.close();
  const chmodSpy = spyOn(prototype, "chmod").mockRejectedValue(new Error("chmod failed"));
  return () => chmodSpy.mockRestore();
}

function expectWriteFailure(error: unknown, outputPath: string, cause: string): void {
  expect(error).toBeInstanceOf(Exit);
  expect(error).toMatchObject({ _tag: "AtlasWriteFailed", message: `Failed to write ${outputPath}` });
  expect((error as Exit).hint).toBeString();
  expect(((error as Exit).cause as Error).message).toBe(cause);
}

async function runExport(input: { cwd: string; force?: boolean; out?: string; profile?: string }): Promise<unknown> {
  const { ctx } = testContext(exportEnv, {
    args: { cwd: input.cwd, force: input.force ?? false, out: input.out, profile: input.profile },
    positionals: {},
  });
  return await exportEnv.run?.(ctx);
}

describe("atlas export", () => {
  test("writes resolved env to the configured output file", async () => {
    writeConfig({
      defaults: { exportFile: ".env.generated", profiles: ["app:web"] },
      profiles: { "app:web": { vars: { APP: "web", MODE: "test" } } },
    });

    await runExport({ cwd: project });

    expect(readFileSync(join(project, ".env.generated"), "utf8")).toBe("APP=web\nMODE=test\n");
  });

  test("refuses to overwrite an existing output file without force", async () => {
    writeConfig();
    writeFileSync(join(project, ".env.generated"), "EXISTING=1\n", "utf8");

    const error = await caught(runExport({ cwd: project }));

    expect(error).toBeInstanceOf(Exit);
    expect(error).toMatchObject({ _tag: "AtlasOutputExists", hint: "Use --force to overwrite it" });
    expect(readFileSync(join(project, ".env.generated"), "utf8")).toBe("EXISTING=1\n");
  });

  test("allows only one concurrent no-force export to create the output file", async () => {
    const outputPath = join(project, ".env.generated");
    writeConfig();

    const outcomes = await Promise.allSettled([runExport({ cwd: project }), runExport({ cwd: project })]);
    const fulfilled = outcomes.filter((outcome) => outcome.status === "fulfilled");
    const rejected = outcomes.filter((outcome) => outcome.status === "rejected");

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]?.reason).toBeInstanceOf(Exit);
    expect(readFileSync(outputPath, "utf8")).toBe("APP=web\n");
  });

  test.each([false, true])(
    "creates new exports with exact private permissions under a restrictive umask (force=%p)",
    async (force) => {
      const outputPath = join(project, ".env.generated");
      writeConfig();
      const previousUmask = process.umask(RESTRICTIVE_UMASK);

      try {
        await runExport({ cwd: project, force });
      } finally {
        process.umask(previousUmask);
      }

      expect(readFileSync(outputPath, "utf8")).toBe("APP=web\n");
      expect(statSync(outputPath).mode & PERMISSIONS_MASK).toBe(PRIVATE_FILE_MODE);
    },
  );

  test("tightens permissions when force-overwriting an existing export", async () => {
    const outputPath = join(project, ".env.generated");
    writeConfig();
    writeFileSync(outputPath, "EXISTING=1\n", "utf8");
    chmodSync(outputPath, PUBLIC_FILE_MODE);

    await runExport({ cwd: project, force: true });

    expect(readFileSync(outputPath, "utf8")).toBe("APP=web\n");
    expect(statSync(outputPath).mode & PERMISSIONS_MASK).toBe(PRIVATE_FILE_MODE);
  });

  test("preserves existing content when force chmod fails before truncation", async () => {
    const outputPath = join(project, ".env.generated");
    const existingContent = "EXISTING=1\n";
    writeConfig();
    writeFileSync(outputPath, existingContent, "utf8");
    const restoreChmod = await failChmod();

    let error: unknown;
    try {
      error = await caught(runExport({ cwd: project, force: true }));
    } finally {
      restoreChmod();
    }

    expectWriteFailure(error, outputPath, "chmod failed");
    expect(readFileSync(outputPath, "utf8")).toBe(existingContent);
  });

  test("removes an incomplete no-force export when setting permissions fails", async () => {
    const outputPath = join(project, ".env.generated");
    writeConfig();
    const restoreChmod = await failChmod();
    let error: unknown;
    try {
      error = await caught(runExport({ cwd: project }));
    } finally {
      restoreChmod();
    }
    expectWriteFailure(error, outputPath, "chmod failed");
    expect(existsSync(outputPath)).toBe(false);
    await runExport({ cwd: project });
    expect(readFileSync(outputPath, "utf8")).toBe("APP=web\n");
  });

  test("force replaces an output symlink without modifying its target", async () => {
    const outputPath = join(project, ".env.generated");
    const targetPath = join(tmpRoot, "target.env");
    writeConfig();
    writeFileSync(targetPath, "TARGET=preserved\n", "utf8");
    symlinkSync(targetPath, outputPath);

    await runExport({ cwd: project, force: true });

    expect(lstatSync(outputPath).isSymbolicLink()).toBe(false);
    expect(readFileSync(outputPath, "utf8")).toBe("APP=web\n");
    expect(readFileSync(targetPath, "utf8")).toBe("TARGET=preserved\n");
  });

  test("uses explicit profiles and output path when provided", async () => {
    writeConfig({ profiles: { "app:web": { vars: { APP: "web" } }, "env:prod": { vars: { MODE: "production" } } } });

    await runExport({ cwd: project, out: ".env.prod", profile: "app:web,env:prod" });

    expect(readFileSync(join(project, ".env.prod"), "utf8")).toBe("APP=web\nMODE=production\n");
  });

  test("resolves a relative --out against the caller's cwd rather than the project root", async () => {
    const nested = join(project, "apps", "web");
    writeConfig({ defaults: { profiles: ["app:web"] }, profiles: { "app:web": { vars: { APP: "web" } } } });
    mkdirSync(nested, { recursive: true });

    await runExport({ cwd: nested, out: "out.env" });

    expect(readFileSync(join(nested, "out.env"), "utf8")).toBe("APP=web\n");
    expect(existsSync(join(project, "out.env"))).toBe(false);
  });

  test.each(["", "   ", ",", " , , "])("rejects an explicitly empty profile value %j", async (profile) => {
    writeConfig();

    await expect(runExport({ cwd: project, profile })).rejects.toThrow("--profile must include at least one profile");
    expect(existsSync(join(project, ".env.generated"))).toBe(false);
  });

  test("reports an unrepresentable value as a tagged user error without the value or a file", async () => {
    writeConfig({
      defaults: { exportFile: ".env.generated", profiles: ["app"] },
      profiles: { app: { vars: { GREETING: 'line one\nsay "unrepresentable"' } } },
    });

    const error = await caught(runExport({ cwd: project }));

    expect(error).toBeInstanceOf(Exit);
    expect((error as Exit)._tag).toBe("DotenvUnrepresentableValue");
    expect((error as Exit).message).toBe("Unrepresentable dotenv value for key GREETING");
    expect((error as Exit).hint).toContain("atlas run");
    expect(JSON.stringify(error)).not.toContain("unrepresentable");
    expect(existsSync(join(project, ".env.generated"))).toBe(false);
  });

  test.each([
    { name: "a missing directory", setup: (path: string) => path },
    {
      name: "a regular file",
      setup: (path: string) => {
        writeFileSync(path, "");
        return path;
      },
    },
  ])("refuses --cwd that is $name before resolving or writing anything", async ({ setup }) => {
    writeConfig({
      defaults: { exportFile: ".env.generated", profiles: ["app"] },
      profiles: { app: { vars: { APP: "web" } } },
    });
    const cwd = setup(join(project, "apps-typo"));

    const error = await caught(runExport({ cwd, out: "out.env" }));

    expect(error).toBeInstanceOf(UsageError);
    expect((error as UsageError).message).toBe(`Working directory is not a directory: ${cwd}`);
    expect(existsSync(join(cwd, "out.env"))).toBe(false);
    expect(existsSync(join(project, ".env.generated"))).toBe(false);
  });
});

describe("atlas export through the CLI", () => {
  function runCli(argv: readonly string[], cwd = project) {
    return spawnAtlas(argv, { cwd, home: join(tmpRoot, "home") });
  }

  test.each([[["--out", "-"]], [["--out=-"]], [["-o", "-"]], [["--out", "-", "--force"]]])(
    "prints exactly the dotenv body with %j and writes no file",
    async (argv) => {
      writeConfig({
        defaults: { exportFile: ".env.generated", profiles: ["app:web"] },
        profiles: { "app:web": { vars: { APP: "web" } } },
      });
      const before = readdirSync(project).sort();

      const result = await runCli(["export", ...argv]);

      expect(result).toEqual({ exitCode: 0, stderr: "", stdout: "APP=web\n" });
      expect(readdirSync(project).sort()).toEqual(before);
      expect(existsSync(join(project, "-"))).toBe(false);
    },
  );

  test.each([
    { argv: ["export", "--out", "-", "-p", "broken"], message: "Atlas env file not found" },
    { argv: ["export", "--out", "-", "--cwd", "missing"], message: "Working directory is not a directory" },
    { argv: ["export", "--out", "-", "-p", "unknown"], message: "Unknown Atlas profile: unknown" },
  ])("keeps stdout empty when --out - fails: $message", async ({ argv, message }) => {
    writeConfig({ profiles: { broken: { envFiles: ["missing.env"] }, ok: { vars: { SECRET: "value" } } } });

    const result = await runCli(argv);

    expect(result.exitCode).not.toBe(0);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain(message);
  });

  test("rejects --out - with --json as a usage error document", async () => {
    writeConfig();

    const result = await runCli(["export", "--out", "-", "--json"]);

    expect(result.exitCode).toBe(USAGE_EXIT_CODE);
    expect(JSON.parse(result.stdout).error).toMatchObject({
      _tag: "UsageError",
      exitCode: USAGE_EXIT_CODE,
      message: "--out - cannot be combined with --json",
    });
    expect(existsSync(join(project, ".env.generated"))).toBe(false);
  });

  test("writes a file named - with --out ./-", async () => {
    writeConfig();

    const result = await runCli(["export", "--out", "./-"]);

    expect(result.exitCode).toBe(0);
    expect(readFileSync(join(project, "-"), "utf8")).toBe("APP=web\n");
  });

  test("rejects the removed --stdout as an unknown option without writing a file", async () => {
    writeConfig();

    const result = await runCli(["export", "--stdout"]);

    expect(result.exitCode).toBe(USAGE_EXIT_CODE);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("Unknown option: --stdout");
    expect(existsSync(join(project, ".env.generated"))).toBe(false);
  });

  test("writes one JSON document describing the export with --json", async () => {
    writeConfig({
      defaults: { exportFile: ".env.generated", profiles: ["app"] },
      profiles: { app: { vars: { MODE: "test", APP: "web" } } },
    });

    const result = await runCli(["export", "--json"]);

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({
      keys: ["APP", "MODE"],
      path: join(project, ".env.generated"),
      profiles: ["app"],
    });
    expect(readFileSync(join(project, ".env.generated"), "utf8")).toBe("APP=web\nMODE=test\n");
  });
});

describe("atlas export with no profile to apply", () => {
  const configPath = () => join(project, ".atlas", "config.json");

  function runCli(argv: readonly string[], cwd: string) {
    return spawnAtlas(argv, { cwd, home: join(tmpRoot, "home") });
  }

  function emptyDirectory(): string {
    const empty = join(tmpRoot, "empty");
    mkdirSync(empty, { recursive: true });
    return empty;
  }

  function writeConfigWithoutDefaults(): string[] {
    writeConfig({ defaults: { exportFile: ".env.generated" }, profiles: { app: { vars: { APP: "web" } } } });
    writeFileSync(join(project, ".env.generated"), "EXISTING=1\n");
    writeFileSync(join(project, "custom.env"), "CUSTOM=1\n");
    return readdirSync(project).sort();
  }

  test.each([[[]], [["--force"]], [["--out", "-"]]])(
    "refuses without any Atlas config and points at atlas init: %j",
    async (argv) => {
      const empty = emptyDirectory();

      const result = await runCli(["export", ...argv], empty);

      expect(result.exitCode).toBe(1);
      expect(result.stdout).toBe("");
      expect(result.stderr).toContain("Nothing to export: no Atlas config found");
      expect(result.stderr).toContain("Run 'atlas init' to create a config");
      expect(readdirSync(empty)).toEqual([]);
    },
  );

  test.each([[[]], [["--force"]], [["--out", "-"]], [["--out", "custom.env", "--force"]]])(
    "refuses with a config but no default profile and points at --profile: %j",
    async (argv) => {
      const before = writeConfigWithoutDefaults();

      const result = await runCli(["export", ...argv], project);

      expect(result.exitCode).toBe(1);
      expect(result.stdout).toBe("");
      expect(result.stderr).toContain("Nothing to export: no Atlas profile applies");
      expect(result.stderr).toContain(`Pass --profile <name>, or set defaults.profiles in ${configPath()}`);
      expect(readdirSync(project).sort()).toEqual(before);
      expect(readFileSync(join(project, ".env.generated"), "utf8")).toBe("EXISTING=1\n");
      expect(readFileSync(join(project, "custom.env"), "utf8")).toBe("CUSTOM=1\n");
    },
  );

  test("writes AtlasNothingToExport error documents in JSON mode", async () => {
    const empty = emptyDirectory();
    writeConfigWithoutDefaults();

    const withoutConfig = await runCli(["export", "--json"], empty);
    const withConfig = await runCli(["export", "--force", "--json"], project);

    expect(withoutConfig.exitCode).toBe(1);
    expect(JSON.parse(withoutConfig.stdout).error).toEqual({
      _tag: "AtlasNothingToExport",
      causes: [],
      exitCode: 1,
      hint: "Run 'atlas init' to create a config",
      message: "Nothing to export: no Atlas config found",
    });
    expect(withConfig.exitCode).toBe(1);
    expect(JSON.parse(withConfig.stdout).error).toEqual({
      _tag: "AtlasNothingToExport",
      causes: [],
      exitCode: 1,
      hint: `Pass --profile <name>, or set defaults.profiles in ${configPath()}`,
      message: "Nothing to export: no Atlas profile applies",
    });
    expect(readdirSync(empty)).toEqual([]);
  });
});
