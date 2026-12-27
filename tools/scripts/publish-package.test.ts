import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fakeRegistryFactory, initCommittedRepository, runProcess } from "./test-support";

const roots: string[] = [];
const fakeRegistry = fakeRegistryFactory();
const PUBLISH_SCRIPT = join(import.meta.dir, "publish-package.ts");
const PACKAGE_NAME = "@fixture/publish-wrapper";
const JSON_INDENT = 2;
const USAGE_PATTERN = /Usage: bun \.\/publish-package\.ts \.\/packages\/ariadne \[--dry-run\]/;

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { force: true, recursive: true });
});

async function createFixture() {
  const root = mkdtempSync(join(tmpdir(), "publish-wrapper-"));
  roots.push(root);
  const packageDirectory = join(root, "package");
  const manifestPath = join(packageDirectory, "package.json");
  const preparationCountPath = join(root, ".git", "preparation-count");
  mkdirSync(packageDirectory);
  const originalManifest = `${JSON.stringify(
    { files: ["source.ts"], name: PACKAGE_NAME, scripts: { "package:prepare": "bun prepare.ts" }, version: "1.0.0" },
    null,
    JSON_INDENT,
  )}\n`;
  writeFileSync(manifestPath, originalManifest);
  writeFileSync(join(packageDirectory, "source.ts"), "export const value = 1;\n");
  writeFileSync(
    join(packageDirectory, "prepare.ts"),
    [
      `const countFile = Bun.file(${JSON.stringify(preparationCountPath)});`,
      "const count = await countFile.exists() ? Number(await countFile.text()) : 0;",
      "await Bun.write(countFile, String(count + 1));",
      'const manifest = await Bun.file("package.json").json();',
      'await Bun.write("package.json", JSON.stringify({ ...manifest, prepared: true }));',
    ].join("\n"),
  );
  await initCommittedRepository(root);
  const registry = fakeRegistry(join(root, ".git"));

  async function invoke(args: string[]) {
    const { exitCode, stderr, stdout } = await runProcess([process.execPath, PUBLISH_SCRIPT, ...args], {
      cwd: root,
      env: registry.env,
    });
    return { exitCode, output: `${stdout}\n${stderr}` };
  }

  return { ...registry, invoke, manifestPath, originalManifest, preparationCountPath };
}

describe("publish-package entry point", () => {
  test.each([
    { args: ["package"], dryRun: false },
    { args: ["--dry-run", "package"], dryRun: true },
    { args: ["package", "--dry-run"], dryRun: true },
  ])("prepares once and restores the source manifest for %j", async ({ args, dryRun }) => {
    const fixture = await createFixture();

    const result = await fixture.invoke([...args]);

    expect(result.output).not.toContain("Publish failed");
    expect(result.exitCode).toBe(0);
    expect(readFileSync(fixture.preparationCountPath, "utf8")).toBe("1");
    expect(readFileSync(fixture.manifestPath, "utf8")).toBe(fixture.originalManifest);
    expect(fixture.publications.map((publication) => publication.name)).toEqual(dryRun ? [] : [PACKAGE_NAME]);
    if (dryRun) expect(fixture.requests).toEqual([]);
  });

  test.each([
    { args: ["package", "--dry-run", "--dry-run"], error: "Duplicate flag: --dry-run" },
    { args: ["--dry-run", "--dry-run"], error: "Duplicate flag: --dry-run" },
    { args: ["package", "--tag"], error: "Unknown flag: --tag" },
    { args: ["-f"], error: "Unknown flag: -f" },
    { args: ["package", "extra"], error: "Unexpected extra package: extra" },
    { args: ["package", "--dry-run", "extra"], error: "Unexpected extra package: extra" },
    { args: [], error: "No package provided" },
    { args: ["--dry-run"], error: "No package provided" },
  ])("rejects invalid arguments before preparation: %j", async ({ args, error }) => {
    const fixture = await createFixture();

    const result = await fixture.invoke([...args]);

    expect(result.exitCode).toBe(1);
    expect(result.output).toContain(error);
    expect(result.output).toMatch(USAGE_PATTERN);
    expect(existsSync(fixture.preparationCountPath)).toBe(false);
    expect(readFileSync(fixture.manifestPath, "utf8")).toBe(fixture.originalManifest);
    expect(fixture.requests).toEqual([]);
  });
});
