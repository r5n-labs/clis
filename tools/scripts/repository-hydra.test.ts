import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { runProcess } from "./test-support";

type Schema = { $comment?: string; $id?: string; $ref?: string; properties?: Record<string, unknown> };
type Job = { steps: { env?: Record<string, string>; name?: string; run?: string }[] };

const REPOSITORY_ROOT = join(import.meta.dir, "../..");
const DEVELOP = "https://raw.githubusercontent.com/r5n-labs/clis/refs/heads/develop/";
const SCHEMA = "hydra/schema.json";
const FORMER_SCHEMA = "packages/hydra/schema.json";
const ENTRY = "npm/hydra/service-entry.js";
const FORMER_ENTRY = "dist/cli.js";
const ENTRY_TEST = "hydra/scripts/entry-test.sh";
const ENTRY_TEST_TIMEOUT_MS = 60_000;
const read = (path: string) => readFileSync(join(REPOSITORY_ROOT, path), "utf8");
const readSchema = (path: string) => JSON.parse(read(path)) as Schema;

describe("the hydra package", () => {
  test("comes from its release unit and from no workspace package", async () => {
    expect(existsSync(join(REPOSITORY_ROOT, "packages/hydra/package.json"))).toBe(false);
    const report = await runProcess(["bun", "run", "--silent", "sis", "check", "--json"], { cwd: REPOSITORY_ROOT });
    expect(report.exitCode, report.stderr).toBe(0);
    const { packages } = JSON.parse(report.stdout) as { packages: { name: string; version: string }[] };
    const launcher = JSON.parse(read("hydra/npm/hydra/package.json")) as { version: string };
    expect(packages.filter(({ name }) => name.startsWith("@r5n/hydra"))).toMatchObject([
      { name: "@r5n/hydra", version: launcher.version },
    ]);
  });
});

describe("the editor schema of hydra", () => {
  test("stands at the address that its comment gives", () => {
    const schema = readSchema(SCHEMA);
    expect(schema.$id).toBe(`${DEVELOP}${SCHEMA}`);
    expect(schema.$comment).toContain(`${DEVELOP}${SCHEMA}`);
    expect(Object.keys(schema.properties ?? {})).toContain("profiles");
  });

  test("is still found by the configs that name its former address", () => {
    const former = readSchema(FORMER_SCHEMA);
    expect(former.$id).toBe(`${DEVELOP}${FORMER_SCHEMA}`);
    expect(former.$ref).toBe(`${DEVELOP}${SCHEMA}`);
    expect(former).not.toHaveProperty("properties");
  });
});

describe("the file that the service definitions of Hydra 2 start", () => {
  test("ships at its former path in the launcher package", () => {
    const { files } = JSON.parse(read("hydra/npm/hydra/package.json")) as { files: string[] };
    expect(files).toContain(FORMER_ENTRY);
    expect(read("hydra/release.conf")).toContain(`${ENTRY}:${FORMER_ENTRY}`);
  });

  test(
    "stands for the program: arguments, streams, environment, signals and ending",
    async () => {
      const result = await runProcess(["sh", ENTRY_TEST, process.execPath, "node"], { cwd: REPOSITORY_ROOT });
      expect(result.exitCode, result.stderr).toBe(0);
    },
    ENTRY_TEST_TIMEOUT_MS,
  );

  test("is tested in CI under every Bun release that the images pin", () => {
    const { jobs } = Bun.YAML.parse(read(".github/workflows/ci.yml")) as { jobs: Record<string, Job> };
    const step = jobs["linux-launchers"]?.steps.find(({ env }) => env?.BUN_IMAGES !== undefined);
    const perImage = step?.run?.split("for image in $BUN_IMAGES; do")[1];
    expect(perImage).toContain(`--entrypoint sh "$image" /repo/${ENTRY_TEST} bun`);
  });
});
