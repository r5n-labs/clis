import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SISYPHUS_DEFAULT_CONFIG } from "../../src/constants";
import { BumpType } from "../../src/domain/BumpType";
import { Package } from "../../src/domain/Package";
import { Stone } from "../../src/domain/Stone";
import { ChangelogGenerator } from "../../src/services/ChangelogGenerator";

const WRITE_ONLY_MODE = 0o200;
const READ_WRITE_MODE = 0o600;

describe("ChangelogGenerator rollback", () => {
  const originalCwd = process.cwd();
  let root: string | undefined;

  afterEach(() => {
    process.chdir(originalCwd);
    if (root) rmSync(root, { force: true, recursive: true });
    root = undefined;
  });

  test("preserves the first snapshot when root and package changelogs are the same file", async () => {
    root = mkdtempSync(join(tmpdir(), "sisyphus-changelog-"));
    process.chdir(root);

    const original = "# Changelog\n\nExisting release\n";
    writeFileSync("CHANGELOG.md", original);
    writeFileSync("package.json", '{"name":"fixture","version":"1.0.0"}\n');

    const config = { ...SISYPHUS_DEFAULT_CONFIG.changelog, root: true };
    const generator = new ChangelogGenerator(config);
    const pkg = new Package({ bump: BumpType.Patch, file: "package.json", name: "fixture", version: "1.0.0" });
    const stone = Stone.fromJson({ id: "0001-testtest", message: "ship it", patch: ["fixture"] });

    await generator.generate([stone], [pkg]);
    expect(readFileSync("CHANGELOG.md", "utf-8")).not.toBe(original);

    await generator.rollback();
    expect(readFileSync("CHANGELOG.md", "utf-8")).toBe(original);
  });

  test.skipIf(process.getuid?.() === 0 || process.platform === "win32")(
    "preserves unreadable existing history through generation failure and rollback",
    async () => {
      root = mkdtempSync(join(tmpdir(), "sisyphus-changelog-"));
      const path = join(root, "CHANGELOG.md");
      const original = "# Changelog\n\nExisting release\n";
      writeFileSync(path, original);
      chmodSync(path, WRITE_ONLY_MODE);
      const generator = new ChangelogGenerator({ ...SISYPHUS_DEFAULT_CONFIG.changelog, root: false });
      const pkg = new Package({
        file: join(root, "package.json"),
        name: "fixture",
        version: "1.0.0",
        newVersion: "1.0.1",
      });
      const stone = Stone.fromJson({ id: "0001-testtest", message: "ship it", patch: ["fixture"] });

      try {
        expect(() => readFileSync(path)).toThrow();
        await expect(generator.generate([stone], [pkg])).rejects.toMatchObject({ code: "EACCES" });
        await generator.rollback();
        expect(existsSync(path)).toBe(true);
        chmodSync(path, READ_WRITE_MODE);
        expect(readFileSync(path, "utf8")).toBe(original);
      } finally {
        if (existsSync(path)) chmodSync(path, READ_WRITE_MODE);
      }
    },
  );
});

describe("ChangelogGenerator existing history", () => {
  const originalCwd = process.cwd();
  let root: string | undefined;

  afterEach(() => {
    process.chdir(originalCwd);
    if (root) rmSync(root, { force: true, recursive: true });
    root = undefined;
  });

  async function generateOver(existing: string | null): Promise<string> {
    root = mkdtempSync(join(tmpdir(), "sisyphus-changelog-"));
    process.chdir(root);
    if (existing !== null) writeFileSync("CHANGELOG.md", existing);
    const generator = new ChangelogGenerator({ ...SISYPHUS_DEFAULT_CONFIG.changelog, packageHeader: "{version}" });
    const pkg = new Package({ bump: BumpType.Patch, file: "package.json", name: "fixture", version: "1.0.0" });
    const stone = Stone.fromJson({ id: "0001-testtest", message: "ship it", patch: ["fixture"] });
    await generator.generate([stone], [pkg.withVersions("1.0.0", "1.0.1")]);
    return readFileSync("CHANGELOG.md", "utf-8");
  }

  test.each([
    ["## 1.0.0\n\n- old fix\n"],
    ["# [1.0.0](https://example.com/compare) (2026-01-01)\n\n- old fix\n"],
    ["## [1.0.0](https://example.com/compare) (2026-01-01)\n\n- old fix\n"],
    ["# v1.0.0\n\n- old fix\n"],
  ])("keeps a release heading on the first line with its notes: %j", async (existing) => {
    const output = await generateOver(existing);

    expect(output.startsWith("# fixture\n\n## 1.0.1\n")).toBe(true);
    expect(output).toContain(existing.trim());
  });

  test("keeps an existing H1 title above the new entry", async () => {
    const output = await generateOver("# @scope/fixture\n\n## 1.0.0\n\n- old fix\n");

    expect(output.startsWith("# @scope/fixture\n\n## 1.0.1\n")).toBe(true);
    expect(output).toContain("## 1.0.0\n\n- old fix");
  });

  test("uses the package title when the file has no heading", async () => {
    const output = await generateOver("Some notes\n");

    expect(output.startsWith("# fixture\n\n## 1.0.1\n")).toBe(true);
    expect(output.endsWith("Some notes\n")).toBe(true);
  });

  test("does not keep a carriage return in a CRLF title", async () => {
    const output = await generateOver("# Changelog\r\n\r\n## 1.0.0\r\n");

    expect(output.startsWith("# Changelog\n\n## 1.0.1\n")).toBe(true);
  });
});

describe("ChangelogGenerator dependency updates", () => {
  const originalCwd = process.cwd();
  let root: string | undefined;

  afterEach(() => {
    process.chdir(originalCwd);
    if (root) rmSync(root, { force: true, recursive: true });
    root = undefined;
  });

  function released(name: string, dependsOn: string[], bump: BumpType): Package {
    mkdirSync(join(root ?? "", name), { recursive: true });
    return new Package({
      bump,
      file: join(root ?? "", name, "package.json"),
      name,
      newVersion: "1.0.1",
      version: "1.0.0",
      workspaceDependencies: dependsOn.map((dependency) => ({
        kind: "dependencies" as const,
        name: dependency,
        specifier: "workspace:*",
      })),
    });
  }

  test("lists the package's own bumped workspace dependencies, not the stone's direct packages", async () => {
    root = mkdtempSync(join(tmpdir(), "sisyphus-changelog-deps-"));
    process.chdir(root);
    const packages = [
      released("a", [], BumpType.Patch),
      released("b", [], BumpType.Patch),
      released("c", ["a"], BumpType.Dependency),
      released("d", ["c"], BumpType.Dependency),
    ];
    const stone = Stone.fromJson({ dependency: ["c", "d"], id: "0001-testtest", message: "fix", patch: ["a", "b"] });

    await new ChangelogGenerator(SISYPHUS_DEFAULT_CONFIG.changelog).generate([stone], packages);

    const c = readFileSync(join(root, "c/CHANGELOG.md"), "utf-8");
    const d = readFileSync(join(root, "d/CHANGELOG.md"), "utf-8");
    expect(c).toContain("- `a` 1.0.0 → 1.0.1");
    expect(c).not.toContain("`b`");
    expect(d).toContain("- `c` 1.0.0 → 1.0.1");
    expect(d).not.toContain("`a`");
    expect(d).not.toContain("`b`");
  });

  test("ignores dependency kinds that are not configured to propagate", async () => {
    root = mkdtempSync(join(tmpdir(), "sisyphus-changelog-deps-"));
    process.chdir(root);
    const packages = [released("a", [], BumpType.Patch), released("c", ["a"], BumpType.Patch)];
    const stone = Stone.fromJson({ id: "0001-testtest", message: "fix", patch: ["a", "c"] });

    await new ChangelogGenerator(SISYPHUS_DEFAULT_CONFIG.changelog, ["peerDependencies"]).generate([stone], packages);

    expect(readFileSync(join(root, "c/CHANGELOG.md"), "utf-8")).not.toContain(
      SISYPHUS_DEFAULT_CONFIG.changelog.sections.dependencies,
    );
  });
});

describe("ChangelogGenerator entry order", () => {
  const originalCwd = process.cwd();
  const existing = "# Changelog\n\n## 1.0.0\n\n- first release\n";
  let root: string | undefined;

  afterEach(() => {
    process.chdir(originalCwd);
    if (root) rmSync(root, { force: true, recursive: true });
    root = undefined;
  });

  async function generateWith(append: boolean): Promise<{ pkg: string; root: string }> {
    root = mkdtempSync(join(tmpdir(), "sisyphus-changelog-order-"));
    process.chdir(root);
    mkdirSync("pkg");
    writeFileSync("CHANGELOG.md", existing);
    writeFileSync("pkg/CHANGELOG.md", existing);
    const config = { ...SISYPHUS_DEFAULT_CONFIG.changelog, append, packageHeader: "{version}", root: true };
    const pkg = new Package({ bump: BumpType.Patch, file: "pkg/package.json", name: "fixture", version: "1.0.0" });
    const stone = Stone.fromJson({ id: "0001-testtest", message: "ship it", patch: ["fixture"] });
    await new ChangelogGenerator(config).generate([stone], [pkg.withVersions("1.0.0", "1.0.1")]);
    return { pkg: readFileSync("pkg/CHANGELOG.md", "utf-8"), root: readFileSync("CHANGELOG.md", "utf-8") };
  }

  test("writes the newest entry first by default", async () => {
    expect(SISYPHUS_DEFAULT_CONFIG.changelog.append).toBe(false);

    const output = await generateWith(SISYPHUS_DEFAULT_CONFIG.changelog.append);

    expect(output.pkg.startsWith("# Changelog\n\n## 1.0.1\n")).toBe(true);
    expect(output.pkg.endsWith("## 1.0.0\n\n- first release\n")).toBe(true);
    expect(output.root.indexOf("fixture@1.0.1")).toBeLessThan(output.root.indexOf("## 1.0.0"));
  });

  test("append puts the new entry after the existing entries in package and root changelogs", async () => {
    const output = await generateWith(true);

    expect(output.pkg.startsWith("# Changelog\n\n## 1.0.0\n\n- first release\n\n## 1.0.1\n")).toBe(true);
    expect(output.pkg.endsWith("\n")).toBe(true);
    expect(output.pkg.match(/^# /gm)).toHaveLength(1);
    expect(output.root.startsWith("# Changelog\n\n## 1.0.0\n\n- first release\n\n## ")).toBe(true);
    expect(output.root.indexOf("## 1.0.0")).toBeLessThan(output.root.indexOf("fixture@1.0.1"));
  });
});
