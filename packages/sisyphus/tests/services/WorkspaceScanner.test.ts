import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Exit } from "@r5n/cli-core";
import { Package } from "../../src/domain/Package";
import { Stone } from "../../src/domain/Stone";
import { WorkspaceScanner } from "../../src/services/WorkspaceScanner";
import { createWorkspaceFixture } from "../helpers/workspace";

describe("WorkspaceScanner.scan()", () => {
  const originalCwd = process.cwd();
  let root: string | undefined;

  afterEach(() => {
    process.chdir(originalCwd);
    if (root) rmSync(root, { force: true, recursive: true });
    root = undefined;
  });

  test("includes private packages so stones in all-private monorepos resolve", async () => {
    root = createWorkspaceFixture([
      { name: "@fixture/app", private: true },
      { name: "@fixture/lib", private: true },
    ]);
    process.chdir(root);

    const { packages, packageNames } = await WorkspaceScanner.scan();

    expect([...packageNames].sort()).toEqual(["@fixture/app", "@fixture/lib"]);
    expect(packages.get("@fixture/app")?.version).toBe("1.0.0");
    expect(packages.get("@fixture/lib")?.version).toBe("1.0.0");
  });

  test("Package.applyStone resolves every package of an all-private stone", async () => {
    root = createWorkspaceFixture([
      { name: "@fixture/app", private: true },
      { name: "@fixture/lib", private: true },
    ]);
    process.chdir(root);

    const { packages } = await WorkspaceScanner.scan();
    const stone = Stone.create({ message: "release", patch: ["@fixture/app", "@fixture/lib"] });
    const updated = Package.applyStone(stone, packages);

    expect(updated.map((pkg) => pkg.name).sort()).toEqual(["@fixture/app", "@fixture/lib"]);
    expect(updated.every((pkg) => pkg.newVersion === "1.0.1")).toBe(true);
  });

  test("filter narrows packageNames but keeps all packages resolvable", async () => {
    root = createWorkspaceFixture([
      { name: "@fixture/app", private: true },
      { name: "@fixture/lib", private: true },
    ]);
    process.chdir(root);

    const { packages, packageNames } = await WorkspaceScanner.scan({ filter: "app" });

    expect([...packageNames]).toEqual(["@fixture/app"]);
    expect(packages.has("@fixture/lib")).toBe(true);
  });

  test("filter narrows a single-package workspace without dropping package resolution", async () => {
    root = createWorkspaceFixture([]);
    process.chdir(root);

    const result = await WorkspaceScanner.scan({ filter: "missing", single: true });

    expect(result.packageNames).toEqual([]);
    expect(result.packages.has("fixture-root")).toBe(true);
  });

  describe("workspace globs", () => {
    function writePackage(dir: string, name: string): void {
      mkdirSync(join(root ?? "", dir), { recursive: true });
      writeFileSync(join(root ?? "", dir, "package.json"), `${JSON.stringify({ name, version: "1.0.0" })}\n`);
    }

    function setWorkspaces(workspaces: string[]): void {
      const rootJson = { name: "fixture-root", private: true, version: "0.0.0", workspaces };
      writeFileSync(join(root ?? "", "package.json"), `${JSON.stringify(rootJson)}\n`);
    }

    test("recursive globs never treat installed dependencies as workspace packages", async () => {
      root = createWorkspaceFixture([{ name: "@fixture/app" }]);
      setWorkspaces(["packages/**"]);
      writePackage("packages/app/node_modules/lodash", "lodash");
      writePackage("packages/app/node_modules/@fixture/app", "@fixture/app");
      process.chdir(root);

      const { packages, packageNames } = await WorkspaceScanner.scan();

      expect([...packageNames]).toEqual(["@fixture/app"]);
      expect(packages.get("@fixture/app")?.file).toBe("packages/app/package.json");
    });

    test("negated workspace patterns exclude the matching package directories", async () => {
      root = createWorkspaceFixture([{ name: "@fixture/app" }, { name: "@fixture/legacy" }]);
      setWorkspaces(["packages/*", "!packages/legacy"]);
      process.chdir(root);

      const { packageNames } = await WorkspaceScanner.scan();

      expect([...packageNames]).toEqual(["@fixture/app"]);
    });

    test("two workspace directories with the same package name fail instead of shadowing each other", async () => {
      root = createWorkspaceFixture([{ name: "@fixture/app" }]);
      setWorkspaces(["packages/*", "apps/*"]);
      writePackage("apps/copy", "@fixture/app");
      process.chdir(root);

      const error = await WorkspaceScanner.scan().catch((cause: unknown) => cause);

      if (!(error instanceof Exit)) throw new Error("Expected an Exit error for a duplicate workspace name");
      expect(error.message).toContain("packages/app/package.json");
      expect(error.message).toContain("apps/copy/package.json");
    });
  });
});
