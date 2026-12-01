import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { preparePackageArtifact } from "./package-artifact";

const roots: string[] = [];
const EXECUTABLE_MODE = 0o755;
const SIGTERM_EXIT_CODE = 143;
const MARKER_POLL_MS = 20;
const PAUSED_PREPARE_MS = 5_000;
const SHORT_PAUSED_PREPARE_MS = 1_000;
const ORPHAN_REWRITE_WAIT_MS = 2_000;

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { force: true, recursive: true });
});

type PackageFixtureOptions = {
  buildsOutput?: boolean;
  commitChanges?: boolean;
  pauseBeforeRewrite?: boolean;
  pauseMarker?: string;
  pauseMs?: number;
  deletesManifest?: boolean;
  prepareFails?: boolean;
  sourceChanges?: boolean;
};

async function createPackageFixture(
  options: PackageFixtureOptions = {},
): Promise<{ artifactPath: string; manifestPath: string; packageDirectory: string; root: string }> {
  const root = mkdtempSync(join(tmpdir(), "package-artifact-repo-"));
  const artifactRoot = mkdtempSync(join(tmpdir(), "package-artifact-output-"));
  roots.push(root, artifactRoot);
  const packageDirectory = join(root, "packages/example");
  const manifestPath = join(packageDirectory, "package.json");
  mkdirSync(packageDirectory, { recursive: true });
  writeFileSync(join(packageDirectory, "source.ts"), "export const value = 1;\n");
  if (options.buildsOutput) writeFileSync(join(packageDirectory, ".gitignore"), "dist/\n");
  const pause = options.pauseMarker
    ? `await Bun.write(${JSON.stringify(options.pauseMarker)}, String(process.pid)); await Bun.sleep(${options.pauseMs ?? PAUSED_PREPARE_MS});`
    : "";
  writeFileSync(
    join(packageDirectory, "prepare.ts"),
    [
      options.pauseBeforeRewrite ? pause : "",
      'const manifest = await Bun.file("package.json").json();',
      'await Bun.write("package.json", JSON.stringify({ ...manifest, prepared: true }, null, 2) + "\\n");',
      options.sourceChanges ? 'await Bun.write("source.ts", "export const value = 2;\\n");' : "",
      options.commitChanges
        ? 'await Bun.$`git -c commit.gpgsign=false commit -q --allow-empty -m "prepare moved head"`;'
        : "",
      options.deletesManifest ? "await Bun.$`rm package.json`;" : "",
      options.buildsOutput ? 'await Bun.write("dist/cli.js", "console.log(1);\\n");' : "",
      options.pauseBeforeRewrite ? "" : pause,
      options.prepareFails || options.deletesManifest ? "process.exit(1);" : "",
    ].join("\n"),
  );
  writeFileSync(
    manifestPath,
    `${JSON.stringify(
      {
        files: options.buildsOutput ? ["source.ts", "dist"] : ["source.ts"],
        name: "@fixture/package-artifact",
        scripts: { "package:prepare": "bun prepare.ts" },
        version: "1.0.0",
      },
      null,
      2,
    )}\n`,
  );
  await Bun.$`git init -q -b main`.cwd(root).quiet();
  await Bun.$`git config user.email artifact@test.local`.cwd(root).quiet();
  await Bun.$`git config user.name "Artifact Test"`.cwd(root).quiet();
  await Bun.$`git add -A`.cwd(root).quiet();
  await Bun.$`git -c commit.gpgsign=false commit -q -m init`.cwd(root).quiet();
  return { artifactPath: join(artifactRoot, "package.tgz"), manifestPath, packageDirectory, root };
}

describe("preparePackageArtifact", () => {
  test("packs a controlled manifest rewrite and restores the source manifest", async () => {
    const fixture = await createPackageFixture();
    const originalManifest = readFileSync(fixture.manifestPath, "utf-8");

    await preparePackageArtifact(fixture.packageDirectory, fixture.artifactPath);

    expect(existsSync(fixture.artifactPath)).toBe(true);
    const packedManifest = JSON.parse(
      (await Bun.$`tar -xOf ${fixture.artifactPath} package/package.json`.quiet()).stdout.toString(),
    ) as { prepared?: unknown };
    expect(packedManifest.prepared).toBe(true);
    expect(readFileSync(fixture.manifestPath, "utf-8")).toBe(originalManifest);
    expect((await Bun.$`git status --porcelain`.cwd(fixture.root).quiet()).stdout.toString()).toBe("");
  });

  test("restores the manifest when preparation mutates it and then fails", async () => {
    const fixture = await createPackageFixture({ prepareFails: true });
    const originalManifest = readFileSync(fixture.manifestPath, "utf-8");

    await expect(preparePackageArtifact(fixture.packageDirectory, fixture.artifactPath)).rejects.toThrow();

    expect(existsSync(fixture.artifactPath)).toBe(false);
    expect(readFileSync(fixture.manifestPath, "utf-8")).toBe(originalManifest);
    expect((await Bun.$`git status --porcelain`.cwd(fixture.root).quiet()).stdout.toString()).toBe("");
  });

  test("restores the manifest when preparation deletes it and then fails", async () => {
    const fixture = await createPackageFixture({ deletesManifest: true });
    const originalManifest = readFileSync(fixture.manifestPath, "utf-8");

    await expect(preparePackageArtifact(fixture.packageDirectory, fixture.artifactPath)).rejects.toThrow();

    expect(existsSync(fixture.artifactPath)).toBe(false);
    expect(readFileSync(fixture.manifestPath, "utf-8")).toBe(originalManifest);
    expect((await Bun.$`git status --porcelain`.cwd(fixture.root).quiet()).stdout.toString()).toBe("");
  });

  test("rejects preparation that changes tracked source before packing", async () => {
    const fixture = await createPackageFixture({ sourceChanges: true });
    const originalManifest = readFileSync(fixture.manifestPath, "utf-8");

    await expect(preparePackageArtifact(fixture.packageDirectory, fixture.artifactPath)).rejects.toThrow(
      "Repository path differs from Git index: packages/example/source.ts",
    );

    expect(existsSync(fixture.artifactPath)).toBe(false);
    expect(readFileSync(fixture.manifestPath, "utf-8")).toBe(originalManifest);
    expect(readFileSync(join(fixture.packageDirectory, "source.ts"), "utf-8")).toBe("export const value = 2;\n");
  });

  test("rejects dirty repository source before running package preparation", async () => {
    const fixture = await createPackageFixture();
    writeFileSync(join(fixture.packageDirectory, "source.ts"), "export const value = 2;\n");

    await expect(preparePackageArtifact(fixture.packageDirectory, fixture.artifactPath)).rejects.toThrow(
      "Repository path differs from Git index: packages/example/source.ts",
    );

    expect(existsSync(fixture.artifactPath)).toBe(false);
  });

  test("rejects ignored inputs that a build would copy into generated output", async () => {
    const fixture = await createPackageFixture();
    const manifest = JSON.parse(readFileSync(fixture.manifestPath, "utf-8"));
    writeFileSync(
      fixture.manifestPath,
      `${JSON.stringify(
        { ...manifest, files: ["dist"], scripts: { "package:prepare": "bun copy-ignored.ts" } },
        null,
        2,
      )}\n`,
    );
    writeFileSync(
      join(fixture.packageDirectory, "copy-ignored.ts"),
      'await Bun.write("dist/output.js", await Bun.file("payload.txt").text());\n',
    );
    writeFileSync(join(fixture.packageDirectory, ".gitignore"), "dist/\npayload.txt\n");
    await Bun.$`git add packages/example`.cwd(fixture.root).quiet();
    await Bun.$`git -c commit.gpgsign=false commit -q -m "copy ignored source"`.cwd(fixture.root).quiet();
    writeFileSync(join(fixture.packageDirectory, "payload.txt"), "unbound build input\n");

    await expect(preparePackageArtifact(fixture.packageDirectory, fixture.artifactPath)).rejects.toThrow(
      /Repository contains ignored build inputs outside node_modules:[\s\S]*packages\/example\/payload\.txt[\s\S]*pristine worktree/,
    );

    expect(existsSync(fixture.artifactPath)).toBe(false);
  });

  test("rejects tracked source hidden by assume-unchanged", async () => {
    const fixture = await createPackageFixture();
    await Bun.$`git update-index --assume-unchanged packages/example/source.ts`.cwd(fixture.root).quiet();
    writeFileSync(join(fixture.packageDirectory, "source.ts"), "export const hidden = true;\n");

    await expect(preparePackageArtifact(fixture.packageDirectory, fixture.artifactPath)).rejects.toThrow(
      "Repository index flags hide working tree changes: packages/example/source.ts",
    );

    expect(existsSync(fixture.artifactPath)).toBe(false);
  });

  test("rejects ignored package inputs inside a clean submodule", async () => {
    const fixture = await createPackageFixture();
    const dependency = mkdtempSync(join(tmpdir(), "package-artifact-nested-source-"));
    roots.push(dependency);
    writeFileSync(join(dependency, "tracked.js"), "export const tracked = true;\n");
    await Bun.$`git init -q -b main`.cwd(dependency).quiet();
    await Bun.$`git config user.email artifact@test.local`.cwd(dependency).quiet();
    await Bun.$`git config user.name "Artifact Test"`.cwd(dependency).quiet();
    await Bun.$`git add tracked.js`.cwd(dependency).quiet();
    await Bun.$`git -c commit.gpgsign=false commit -q -m init`.cwd(dependency).quiet();
    await Bun.$`git -c protocol.file.allow=always submodule add -q ${dependency} packages/example/vendor/dependency`
      .cwd(fixture.root)
      .quiet();
    const manifest = JSON.parse(readFileSync(fixture.manifestPath, "utf-8"));
    writeFileSync(
      fixture.manifestPath,
      `${JSON.stringify({ ...manifest, files: ["vendor/dependency/ignored.js"] }, null, 2)}\n`,
    );
    await Bun.$`git add packages/example .gitmodules`.cwd(fixture.root).quiet();
    await Bun.$`git -c commit.gpgsign=false commit -q -m "add nested dependency"`.cwd(fixture.root).quiet();
    const submodule = join(fixture.packageDirectory, "vendor/dependency");
    const excludePath = resolve(
      submodule,
      (await Bun.$`git rev-parse --git-path info/exclude`.cwd(submodule).quiet()).stdout.toString().trim(),
    );
    writeFileSync(excludePath, "ignored.js\n", { flag: "a" });
    writeFileSync(join(submodule, "ignored.js"), "unbound nested payload\n");

    await expect(preparePackageArtifact(fixture.packageDirectory, fixture.artifactPath)).rejects.toThrow(
      /Repository contains ignored build inputs outside node_modules:[\s\S]*packages\/example\/vendor\/dependency\/ignored\.js/,
    );

    expect(existsSync(fixture.artifactPath)).toBe(false);
  });

  test("rejects preparation that moves HEAD and restores the manifest", async () => {
    const fixture = await createPackageFixture({ commitChanges: true });
    const originalManifest = readFileSync(fixture.manifestPath, "utf-8");
    const originalHead = (await Bun.$`git rev-parse HEAD`.cwd(fixture.root).quiet()).stdout.toString().trim();

    await expect(preparePackageArtifact(fixture.packageDirectory, fixture.artifactPath)).rejects.toThrow(
      "Package preparation changed repository source files outside the publish manifest",
    );

    expect(existsSync(fixture.artifactPath)).toBe(false);
    expect(readFileSync(fixture.manifestPath, "utf-8")).toBe(originalManifest);
    expect((await Bun.$`git rev-parse HEAD`.cwd(fixture.root).quiet()).stdout.toString().trim()).not.toBe(originalHead);
  });

  test("rejects concurrent manifest changes while packing and removes the artifact", async () => {
    const fixture = await createPackageFixture();
    const originalManifest = readFileSync(fixture.manifestPath, "utf-8");
    const shimRoot = mkdtempSync(join(tmpdir(), "package-artifact-npm-"));
    roots.push(shimRoot);
    const originalPath = process.env.PATH ?? "";
    const npmPath = Bun.which("npm");
    if (!npmPath) throw new Error("npm is required for package artifact tests");
    writeFileSync(
      join(shimRoot, "npm"),
      [
        "#!/usr/bin/env bun",
        "const args = process.argv.slice(2);",
        'if (args[0] === "pack" && !args.includes("--dry-run")) {',
        '  const manifest = await Bun.file("package.json").json();',
        '  await Bun.write("package.json", JSON.stringify({ ...manifest, dependencies: { injected: "1.0.0" } }, null, 2) + "\\n");',
        "}",
        `const child = Bun.spawn([${JSON.stringify(npmPath)}, ...args], { env: { ...process.env, PATH: ${JSON.stringify(originalPath)} }, stderr: "inherit", stdout: "inherit" });`,
        "process.exit(await child.exited);",
      ].join("\n"),
    );
    chmodSync(join(shimRoot, "npm"), EXECUTABLE_MODE);
    const invocation = `import { preparePackageArtifact } from ${JSON.stringify(join(import.meta.dir, "package-artifact.ts"))}; await preparePackageArtifact(${JSON.stringify(fixture.packageDirectory)}, ${JSON.stringify(fixture.artifactPath)});`;
    const child = Bun.spawn([process.execPath, "-e", invocation], {
      cwd: fixture.packageDirectory,
      env: { ...process.env, PATH: `${shimRoot}:${originalPath}` },
      stderr: "pipe",
      stdout: "pipe",
    });
    const [exitCode, stderr, stdout] = await Promise.all([
      child.exited,
      new Response(child.stderr).text(),
      new Response(child.stdout).text(),
    ]);

    expect(
      exitCode,
      `Artifact subprocess failed (Bun: ${process.execPath}; npm: ${npmPath})\nstdout:\n${stdout}\nstderr:\n${stderr}`,
    ).toBe(1);
    expect(stderr).toContain("Packed manifest does not match the prepared package manifest");
    expect(stderr).toContain("Package manifest changed concurrently");

    expect(existsSync(fixture.artifactPath)).toBe(false);
    expect(readFileSync(fixture.manifestPath, "utf-8")).not.toBe(originalManifest);
    expect(readFileSync(fixture.manifestPath, "utf-8")).toContain('"injected": "1.0.0"');
  });

  test("rejects an ordinary directory restored at an indexed gitlink", async () => {
    const fixture = await createPackageFixture();
    const dependency = mkdtempSync(join(tmpdir(), "package-artifact-submodule-"));
    roots.push(dependency);
    writeFileSync(join(dependency, "source.txt"), "tracked dependency\n");
    await Bun.$`git init -q -b main`.cwd(dependency).quiet();
    await Bun.$`git config user.email artifact@test.local`.cwd(dependency).quiet();
    await Bun.$`git config user.name "Artifact Test"`.cwd(dependency).quiet();
    await Bun.$`git add source.txt`.cwd(dependency).quiet();
    await Bun.$`git -c commit.gpgsign=false commit -q -m init`.cwd(dependency).quiet();
    await Bun.$`git -c protocol.file.allow=always submodule add -q ${dependency} vendor/dependency`
      .cwd(fixture.root)
      .quiet();
    await Bun.$`git -c commit.gpgsign=false commit -q -am "add dependency"`.cwd(fixture.root).quiet();
    rmSync(join(fixture.root, "vendor/dependency"), { force: true, recursive: true });
    mkdirSync(join(fixture.root, "vendor/dependency"), { recursive: true });
    writeFileSync(join(fixture.root, "vendor/dependency/injected.txt"), "unbound source\n");

    await expect(preparePackageArtifact(fixture.packageDirectory, fixture.artifactPath)).rejects.toThrow(
      "Repository gitlink is not initialized: vendor/dependency",
    );

    expect(existsSync(fixture.artifactPath)).toBe(false);
  });

  test("removes its ignored build output so the documented dry run can be followed by a publish", async () => {
    const fixture = await createPackageFixture({ buildsOutput: true });

    await preparePackageArtifact(fixture.packageDirectory, fixture.artifactPath);
    expect(existsSync(join(fixture.packageDirectory, "dist/cli.js"))).toBe(false);
    rmSync(fixture.artifactPath);
    await preparePackageArtifact(fixture.packageDirectory, fixture.artifactPath);

    const packed = (await Bun.$`tar -tzf ${fixture.artifactPath}`.quiet()).stdout.toString();
    expect(packed).toContain("package/dist/cli.js");
    expect((await Bun.$`git status --porcelain --ignored`.cwd(fixture.root).quiet()).stdout.toString()).toBe("");
  });

  test("restores the manifest when interrupted during preparation", async () => {
    const markerRoot = mkdtempSync(join(tmpdir(), "package-artifact-marker-"));
    roots.push(markerRoot);
    const marker = join(markerRoot, "prepare.pid");
    const fixture = await createPackageFixture({ pauseMarker: marker });
    const originalManifest = readFileSync(fixture.manifestPath, "utf-8");
    const invocation = `import { preparePackageArtifact } from ${JSON.stringify(join(import.meta.dir, "package-artifact.ts"))}; await preparePackageArtifact(${JSON.stringify(fixture.packageDirectory)}, ${JSON.stringify(fixture.artifactPath)});`;
    const child = Bun.spawn([process.execPath, "-e", invocation], {
      cwd: fixture.packageDirectory,
      stderr: "pipe",
      stdout: "pipe",
    });
    while (!existsSync(marker)) await Bun.sleep(MARKER_POLL_MS);
    expect(readFileSync(fixture.manifestPath, "utf-8")).not.toBe(originalManifest);

    child.kill("SIGTERM");
    const exitCode = await child.exited;

    expect(exitCode).toBe(SIGTERM_EXIT_CODE);
    expect(readFileSync(fixture.manifestPath, "utf-8")).toBe(originalManifest);
  });

  test("stops package preparation before restoring the manifest when interrupted", async () => {
    const markerRoot = mkdtempSync(join(tmpdir(), "package-artifact-marker-"));
    roots.push(markerRoot);
    const marker = join(markerRoot, "prepare.pid");
    const fixture = await createPackageFixture({
      pauseBeforeRewrite: true,
      pauseMarker: marker,
      pauseMs: SHORT_PAUSED_PREPARE_MS,
    });
    const originalManifest = readFileSync(fixture.manifestPath, "utf-8");
    const invocation = `import { preparePackageArtifact } from ${JSON.stringify(join(import.meta.dir, "package-artifact.ts"))}; await preparePackageArtifact(${JSON.stringify(fixture.packageDirectory)}, ${JSON.stringify(fixture.artifactPath)});`;
    const child = Bun.spawn([process.execPath, "-e", invocation], {
      cwd: fixture.packageDirectory,
      stderr: "pipe",
      stdout: "pipe",
    });
    while (!existsSync(marker)) await Bun.sleep(MARKER_POLL_MS);

    child.kill("SIGTERM");
    const exitCode = await child.exited;
    await Bun.sleep(ORPHAN_REWRITE_WAIT_MS);

    expect(exitCode).toBe(SIGTERM_EXIT_CODE);
    expect(readFileSync(fixture.manifestPath, "utf-8")).toBe(originalManifest);
    expect((await Bun.$`git status --porcelain`.cwd(fixture.root).quiet()).stdout.toString()).toBe("");
  });

  test("verifies tracked paths that git would unquote or trim when read from standard input", async () => {
    const fixture = await createPackageFixture();
    writeFileSync(join(fixture.root, '"quoted.md'), "quoted path\n");
    writeFileSync(join(fixture.root, "trailing\r"), "carriage return path\n");
    writeFileSync(join(fixture.root, "trailing"), "different content\n");
    await Bun.$`git add -A`.cwd(fixture.root).quiet();
    await Bun.$`git -c commit.gpgsign=false commit -q -m "add unusual paths"`.cwd(fixture.root).quiet();

    await preparePackageArtifact(fixture.packageDirectory, fixture.artifactPath);

    expect(existsSync(fixture.artifactPath)).toBe(true);
    expect((await Bun.$`git status --porcelain`.cwd(fixture.root).quiet()).stdout.toString()).toBe("");
  });
});
