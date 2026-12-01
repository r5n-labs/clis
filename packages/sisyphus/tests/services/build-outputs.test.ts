import { describe, expect, test } from "bun:test";
import { Exit } from "@r5n/cli-core";
import { DEFAULT_BUILD_COMMAND } from "../../src/constants";
import { createBuildOutputMatcher, EMPTY_BUILD_OUTPUT_MATCHER } from "../../src/services/release/build-output-matcher";
import { resolveBuildConfig, runBuildCommand } from "../../src/services/release/build-outputs";

describe("createBuildOutputMatcher", () => {
  test("matches nested paths under a package glob", () => {
    const matcher = createBuildOutputMatcher(["packages/*/dist/**"]);

    expect(matcher.isOutput("packages/foo/dist/index.js")).toBe(true);
    expect(matcher.isOutput("packages/foo/dist/types/index.d.ts")).toBe(true);
    expect(matcher.isOutput("packages/foo/distant.js")).toBe(false);
    expect(matcher.isOutput("packages/dist.js")).toBe(false);
  });

  test("treats a trailing slash as a directory glob", () => {
    const matcher = createBuildOutputMatcher(["dist/"]);

    expect(matcher.isOutput("dist/index.js")).toBe(true);
  });

  test("matches submodule-prefixed paths with a recursive glob", () => {
    const matcher = createBuildOutputMatcher(["**/dist/**"]);

    expect(matcher.isOutput("packages/foo/vendor/dep/dist/x.js")).toBe(true);
  });

  test("treats a bare directory pattern as covering everything beneath it", () => {
    const matcher = createBuildOutputMatcher(["packages/*/dist"]);

    expect(matcher.isOutput("packages/foo/dist/x.js")).toBe(true);
    expect(matcher.isOutput("packages/foo/dist/types/x.d.ts")).toBe(true);
    expect(matcher.isOutput("packages/foo/distant.js")).toBe(false);
  });

  test("an exact file pattern matches only itself", () => {
    const matcher = createBuildOutputMatcher(["root-build-count.txt"]);

    expect(matcher.isOutput("root-build-count.txt")).toBe(true);
    expect(matcher.isOutput("root-build-count.txt.bak")).toBe(false);
  });

  test("an empty pattern list never matches", () => {
    expect(createBuildOutputMatcher([])).toBe(EMPTY_BUILD_OUTPUT_MATCHER);
    expect(EMPTY_BUILD_OUTPUT_MATCHER.isOutput("anything")).toBe(false);
  });
});

describe("resolveBuildConfig", () => {
  test("defaults to the per-package build when no config is present", () => {
    expect(resolveBuildConfig(undefined).command).toEqual(DEFAULT_BUILD_COMMAND);
  });

  test("an explicitly empty command disables the per-package build", () => {
    expect(resolveBuildConfig({ command: [], outputs: [], root: [] }).command).toEqual([]);
  });

  test.each([["/abs/**"], ["../up/**"], ["./rel/**"], [""]])("rejects the output pattern %p", (pattern) => {
    expect(() => resolveBuildConfig({ command: [], outputs: [pattern], root: [["bun", "x"]] })).toThrow(Exit);
  });

  test("rejects an empty root command", () => {
    expect(() => resolveBuildConfig({ command: [], outputs: [], root: [[]] })).toThrow("Invalid release.build.root[0]");
  });

  test("rejects an empty argument", () => {
    expect(() => resolveBuildConfig({ command: ["bun", ""], outputs: [], root: [] })).toThrow(
      "Invalid release.build.command",
    );
  });

  test("rejects declared outputs with no build command at all", () => {
    expect(() => resolveBuildConfig({ command: [], outputs: ["dist/**"], root: [] })).toThrow(
      "release.build.outputs is declared but no build command runs",
    );
  });
});

describe("runBuildCommand", () => {
  test("labels a missing executable with the build context", async () => {
    await expect(
      runBuildCommand(["sisyphus-missing-executable-fixture"], process.cwd(), "Failed to build @fixture/foo"),
    ).rejects.toThrow(/^Failed to build @fixture\/foo: /);
  });
});

describe("runBuildCommand failures", () => {
  test("keeps diagnostics a build printed on stdout", async () => {
    const script = 'console.log("src/index.ts(1,7): error TS2322"); process.exit(2);';

    await expect(
      runBuildCommand([process.execPath, "-e", script], process.cwd(), "Failed to build @fixture/foo"),
    ).rejects.toThrow(
      /^Failed to build @fixture\/foo: .* exited with code 2 in .*\nsrc\/index\.ts\(1,7\): error TS2322$/,
    );
  });

  test("bounds the reported output to the last lines", async () => {
    const script = 'for (let i = 0; i < 500; i++) console.error("line " + i); process.exit(1);';

    const error = await runBuildCommand([process.execPath, "-e", script], process.cwd(), "Failed to build").catch(
      (cause: unknown) => cause,
    );

    if (!(error instanceof Error)) throw new Error("Expected the build to fail");
    expect(error.message).toContain("line 499");
    expect(error.message).not.toContain("line 400\n");
  });
});
