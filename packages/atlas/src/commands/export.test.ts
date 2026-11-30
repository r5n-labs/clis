import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { type FileHandle, open } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Exit, UsageError } from "@r5n/cli-core";
import { caught, spawnAtlas, stateConfig, testContext, writeJson } from "../testing/helpers";
import { exportEnv } from "./export";

const PRIVATE_FILE_MODE = 0o600;
const PUBLIC_FILE_MODE = 0o644;
const PERMISSIONS_MASK = 0o777;
const RESTRICTIVE_UMASK = 0o777;
const USAGE_EXIT_CODE = 2;

const originalHome = process.env.HOME;
let tmpRoot: string;

beforeEach(() => {
  tmpRoot = realpathSync(mkdtempSync(join(tmpdir(), "atlas-export-")));
  process.env.HOME = join(tmpRoot, "home");
});

afterEach(() => {
  if (originalHome === undefined) delete process.env.HOME;
  else process.env.HOME = originalHome;
  rmSync(tmpRoot, { force: true, recursive: true });
});

function exportContext(input: {
  cwd: string;
  force?: boolean;
  json?: boolean;
  out?: string;
  profile?: string;
  stdout?: boolean;
}) {
  return testContext(exportEnv, {
    args: {
      cwd: input.cwd,
      force: input.force ?? false,
      out: input.out,
      profile: input.profile,
      stdout: input.stdout ?? false,
    },
    config: stateConfig(tmpRoot),
    json: input.json,
    positionals: {},
  });
}

async function runExport(input: Parameters<typeof exportContext>[0]): Promise<unknown> {
  return await exportEnv.run?.(exportContext(input).ctx);
}

describe("atlas export", () => {
  test("writes resolved env to the configured output file", async () => {
    const project = join(tmpRoot, "repo");
    writeJson(join(project, ".atlas", "config.json"), {
      defaults: { exportFile: ".env.generated", profiles: ["app:web"] },
      profiles: { "app:web": { vars: { APP: "web", MODE: "test" } } },
    });

    await runExport({ cwd: project });

    expect(readFileSync(join(project, ".env.generated"), "utf8")).toBe("APP=web\nMODE=test\n");
  });

  test("refuses to overwrite an existing output file without force", async () => {
    const project = join(tmpRoot, "repo");
    writeJson(join(project, ".atlas", "config.json"), {
      defaults: { exportFile: ".env.generated", profiles: ["app:web"] },
      profiles: { "app:web": { vars: { APP: "web" } } },
    });
    writeFileSync(join(project, ".env.generated"), "EXISTING=1\n", "utf8");

    await expect(runExport({ cwd: project })).rejects.toThrow(Exit);
    expect(readFileSync(join(project, ".env.generated"), "utf8")).toBe("EXISTING=1\n");
  });

  test("allows only one concurrent no-force export to create the output file", async () => {
    const project = join(tmpRoot, "repo");
    const outputPath = join(project, ".env.generated");
    writeJson(join(project, ".atlas", "config.json"), {
      defaults: { exportFile: ".env.generated", profiles: ["app:web"] },
      profiles: { "app:web": { vars: { APP: "web" } } },
    });

    const outcomes = await Promise.allSettled([runExport({ cwd: project }), runExport({ cwd: project })]);
    const fulfilled = outcomes.filter((outcome) => outcome.status === "fulfilled");
    const rejected = outcomes.filter((outcome) => outcome.status === "rejected");

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]?.reason).toBeInstanceOf(Exit);
    expect(readFileSync(outputPath, "utf8")).toBe("APP=web\n");
  });

  test("creates new no-force exports with exact private permissions under a restrictive umask", async () => {
    const project = join(tmpRoot, "repo");
    const outputPath = join(project, ".env.generated");
    writeJson(join(project, ".atlas", "config.json"), {
      defaults: { exportFile: ".env.generated", profiles: ["app:web"] },
      profiles: { "app:web": { vars: { APP: "web" } } },
    });
    const previousUmask = process.umask(RESTRICTIVE_UMASK);

    try {
      await runExport({ cwd: project });
    } finally {
      process.umask(previousUmask);
    }

    expect(statSync(outputPath).mode & PERMISSIONS_MASK).toBe(PRIVATE_FILE_MODE);
  });

  test("creates new force exports with exact private permissions under a restrictive umask", async () => {
    const project = join(tmpRoot, "repo");
    const outputPath = join(project, ".env.generated");
    writeJson(join(project, ".atlas", "config.json"), {
      defaults: { exportFile: ".env.generated", profiles: ["app:web"] },
      profiles: { "app:web": { vars: { APP: "web" } } },
    });
    const previousUmask = process.umask(RESTRICTIVE_UMASK);

    try {
      await runExport({ cwd: project, force: true });
    } finally {
      process.umask(previousUmask);
    }

    expect(readFileSync(outputPath, "utf8")).toBe("APP=web\n");
    expect(statSync(outputPath).mode & PERMISSIONS_MASK).toBe(PRIVATE_FILE_MODE);
  });

  test("tightens permissions when force-overwriting an existing export", async () => {
    const project = join(tmpRoot, "repo");
    const outputPath = join(project, ".env.generated");
    writeJson(join(project, ".atlas", "config.json"), {
      defaults: { exportFile: ".env.generated", profiles: ["app:web"] },
      profiles: { "app:web": { vars: { APP: "web" } } },
    });
    writeFileSync(outputPath, "EXISTING=1\n", "utf8");
    chmodSync(outputPath, PUBLIC_FILE_MODE);

    await runExport({ cwd: project, force: true });

    expect(readFileSync(outputPath, "utf8")).toBe("APP=web\n");
    expect(statSync(outputPath).mode & PERMISSIONS_MASK).toBe(PRIVATE_FILE_MODE);
  });

  test("preserves existing content when force chmod fails before truncation", async () => {
    const project = join(tmpRoot, "repo");
    const outputPath = join(project, ".env.generated");
    const existingContent = "EXISTING=1\n";
    writeJson(join(project, ".atlas", "config.json"), {
      defaults: { exportFile: ".env.generated", profiles: ["app:web"] },
      profiles: { "app:web": { vars: { APP: "web" } } },
    });
    writeFileSync(outputPath, existingContent, "utf8");
    const probeHandle = await open(outputPath, "r+");
    const fileHandlePrototype = Object.getPrototypeOf(probeHandle) as { chmod: FileHandle["chmod"] };
    await probeHandle.close();
    const chmodSpy = spyOn(fileHandlePrototype, "chmod").mockRejectedValue(new Error("chmod failed"));

    try {
      await expect(runExport({ cwd: project, force: true })).rejects.toThrow("chmod failed");
    } finally {
      chmodSpy.mockRestore();
    }

    expect(readFileSync(outputPath, "utf8")).toBe(existingContent);
  });

  test("removes an incomplete no-force export when setting permissions fails", async () => {
    const project = join(tmpRoot, "repo");
    const outputPath = join(project, ".env.generated");
    writeJson(join(project, ".atlas", "config.json"), {
      defaults: { exportFile: ".env.generated", profiles: ["app"] },
      profiles: { app: { vars: { APP: "web" } } },
    });
    const probe = await open(join(tmpRoot, "probe"), "w");
    const prototype = Object.getPrototypeOf(probe) as { chmod: FileHandle["chmod"] };
    await probe.close();
    const chmodSpy = spyOn(prototype, "chmod").mockRejectedValue(new Error("chmod failed"));
    try {
      await expect(runExport({ cwd: project })).rejects.toThrow("chmod failed");
    } finally {
      chmodSpy.mockRestore();
    }
    expect(existsSync(outputPath)).toBe(false);
    await runExport({ cwd: project });
    expect(readFileSync(outputPath, "utf8")).toBe("APP=web\n");
  });

  test("force replaces an output symlink without modifying its target", async () => {
    const project = join(tmpRoot, "repo");
    const outputPath = join(project, ".env.generated");
    const targetPath = join(tmpRoot, "target.env");
    writeJson(join(project, ".atlas", "config.json"), {
      defaults: { exportFile: ".env.generated", profiles: ["app:web"] },
      profiles: { "app:web": { vars: { APP: "web" } } },
    });
    writeFileSync(targetPath, "TARGET=preserved\n", "utf8");
    symlinkSync(targetPath, outputPath);

    await runExport({ cwd: project, force: true });

    expect(lstatSync(outputPath).isSymbolicLink()).toBe(false);
    expect(readFileSync(outputPath, "utf8")).toBe("APP=web\n");
    expect(readFileSync(targetPath, "utf8")).toBe("TARGET=preserved\n");
  });

  test("uses explicit profiles and output path when provided", async () => {
    const project = join(tmpRoot, "repo");
    writeJson(join(project, ".atlas", "config.json"), {
      profiles: { "app:web": { vars: { APP: "web" } }, "env:prod": { vars: { MODE: "production" } } },
    });

    await runExport({ cwd: project, out: ".env.prod", profile: "app:web,env:prod" });

    expect(readFileSync(join(project, ".env.prod"), "utf8")).toBe("APP=web\nMODE=production\n");
  });

  test("resolves a relative --out against the caller's cwd rather than the project root", async () => {
    const project = join(tmpRoot, "repo");
    const nested = join(project, "apps", "web");
    writeJson(join(project, ".atlas", "config.json"), {
      defaults: { profiles: ["app:web"] },
      profiles: { "app:web": { vars: { APP: "web" } } },
    });
    mkdirSync(nested, { recursive: true });

    await runExport({ cwd: nested, out: "out.env" });

    expect(readFileSync(join(nested, "out.env"), "utf8")).toBe("APP=web\n");
    expect(existsSync(join(project, "out.env"))).toBe(false);
  });

  test.each(["", "   ", ",", " , , "])("rejects an explicitly empty profile value %j", async (profile) => {
    const project = join(tmpRoot, "repo");
    writeJson(join(project, ".atlas", "config.json"), {
      defaults: { exportFile: ".env.generated", profiles: ["app:web"] },
      profiles: { "app:web": { vars: { APP: "web" } } },
    });

    await expect(runExport({ cwd: project, profile })).rejects.toThrow("--profile must include at least one profile");
    expect(existsSync(join(project, ".env.generated"))).toBe(false);
  });

  test.each([
    { input: { out: ".env.prod", stdout: true }, message: "--stdout cannot be combined with --out" },
    { input: { json: true, stdout: true }, message: "--stdout cannot be combined with --json" },
  ])("rejects conflicting output modes: $message", async ({ input, message }) => {
    const project = join(tmpRoot, "repo");
    writeJson(join(project, ".atlas", "config.json"), {
      defaults: { profiles: ["app:web"] },
      profiles: { "app:web": { vars: { APP: "web" } } },
    });

    const error = await caught(runExport({ cwd: project, ...input }));

    expect(error).toBeInstanceOf(UsageError);
    expect((error as UsageError).message).toBe(message);
    expect(existsSync(join(project, ".env.prod"))).toBe(false);
  });

  test("emits the written path, applied profiles and key names as its result", async () => {
    const project = join(tmpRoot, "repo");
    writeJson(join(project, ".atlas", "config.json"), {
      defaults: { exportFile: ".env.generated", profiles: ["app:web"] },
      profiles: { "app:web": { vars: { MODE: "test", APP: "web" } } },
    });
    const { ctx, results } = exportContext({ cwd: project, json: true });

    await exportEnv.run?.(ctx);

    expect(results).toEqual([{ keys: ["APP", "MODE"], path: join(project, ".env.generated"), profiles: ["app:web"] }]);
  });

  test("reports an unrepresentable value as a tagged user error without the value or a file", async () => {
    const project = join(tmpRoot, "repo");
    writeJson(join(project, ".atlas", "config.json"), {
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
    const project = join(tmpRoot, "repo");
    writeJson(join(project, ".atlas", "config.json"), {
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
  test("prints exactly the dotenv body with --stdout", async () => {
    const project = join(tmpRoot, "repo");
    writeJson(join(project, ".atlas", "config.json"), {
      defaults: { profiles: ["app:web"] },
      profiles: { "app:web": { vars: { APP: "web" } } },
    });

    const result = await spawnAtlas(["export", "--stdout"], { cwd: project, home: join(tmpRoot, "home") });

    expect(result).toEqual({ exitCode: 0, stderr: "", stdout: "APP=web\n" });
  });

  test.each([
    { argv: ["export", "--stdout", "-p", "broken"], message: "Atlas env file not found" },
    { argv: ["export", "--stdout", "--cwd", "missing"], message: "Working directory is not a directory" },
  ])("keeps stdout empty when --stdout fails: $message", async ({ argv, message }) => {
    const project = join(tmpRoot, "repo");
    writeJson(join(project, ".atlas", "config.json"), {
      profiles: { broken: { envFiles: ["missing.env"] }, ok: { vars: { SECRET: "value" } } },
    });

    const result = await spawnAtlas(argv, { cwd: project, home: join(tmpRoot, "home") });

    expect(result.exitCode).not.toBe(0);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain(message);
  });

  test("writes one JSON document describing the export with --json", async () => {
    const project = join(tmpRoot, "repo");
    writeJson(join(project, ".atlas", "config.json"), {
      defaults: { exportFile: ".env.generated", profiles: ["app"] },
      profiles: { app: { vars: { APP: "web" } } },
    });

    const result = await spawnAtlas(["export", "--json"], { cwd: project, home: join(tmpRoot, "home") });

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({
      keys: ["APP"],
      path: join(project, ".env.generated"),
      profiles: ["app"],
    });
    expect(readFileSync(join(project, ".env.generated"), "utf8")).toBe("APP=web\n");
  });

  test("rejects --stdout with --json as a usage error document", async () => {
    const project = join(tmpRoot, "repo");
    writeJson(join(project, ".atlas", "config.json"), { profiles: {} });

    const result = await spawnAtlas(["export", "--stdout", "--json"], { cwd: project, home: join(tmpRoot, "home") });

    expect(result.exitCode).toBe(USAGE_EXIT_CODE);
    expect(JSON.parse(result.stdout).error.message).toBe("--stdout cannot be combined with --json");
  });
});
