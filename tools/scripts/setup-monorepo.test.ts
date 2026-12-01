import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SCRIPT_PATH = join(import.meta.dir, "setup-monorepo.ts");
const EXECUTABLE_MODE = 0o755;
let fixture: string;
let project: string;
let bin: string;

beforeEach(() => {
  fixture = mkdtempSync(join(tmpdir(), "r5n-setup-"));
  project = join(fixture, "project with spaces and tools");
  bin = join(fixture, "bin");
  mkdirSync(project);
  mkdirSync(bin);
  writeFileSync(
    join(bin, "bun"),
    [
      "#!/bin/sh",
      'if [ "$1" = "install" ] && [ ! -f "$SETUP_DEV_DEPENDENCIES" ]; then',
      '  printf "Script not found: lefthook\\n" >&2',
      "  exit 1",
      "fi",
      'if [ "$SETUP_EXIT_CODE" != "0" ]; then exit "$SETUP_EXIT_CODE"; fi',
      'if [ "$1" = "add" ]; then touch "$SETUP_DEV_DEPENDENCIES"; fi',
      "exit 0",
    ].join("\n"),
  );
  chmodSync(join(bin, "bun"), EXECUTABLE_MODE);
});

afterEach(() => {
  rmSync(fixture, { force: true, recursive: true });
});

async function runSetup(exitCode = "0") {
  const child = Bun.spawn([process.execPath, SCRIPT_PATH], {
    cwd: project,
    env: {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      SETUP_DEV_DEPENDENCIES: join(fixture, "dev-dependencies"),
      SETUP_EXIT_CODE: exitCode,
    },
    stderr: "pipe",
    stdout: "pipe",
  });
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  return { code, stderr, stdout };
}

describe("setup-monorepo", () => {
  test("sets up a path with spaces without treating a tools suffix as the tools workspace", async () => {
    const result = await runSetup();
    expect(result.code).toBe(0);
    expect(existsSync(join(fixture, "dev-dependencies"))).toBe(true);
    expect(existsSync(join(project, ".github/workflows/ci.yml"))).toBe(true);
    expect(existsSync(join(fixture, "package.json"))).toBe(false);
    const manifest = await Bun.file(join(project, "package.json")).json();
    expect(manifest.packageManager).toBe(`bun@${Bun.version}`);
    expect(manifest.scripts.clean).not.toContain("rm -rf bun.lock");
    expect(JSON.stringify(manifest.scripts)).not.toContain("bunx");
  });

  test("preserves workspace catalogues and existing scripts", async () => {
    const catalog = { example: "1.0.0" };
    writeFileSync(
      join(project, "package.json"),
      JSON.stringify({
        name: "existing-project",
        scripts: { lint: "bun custom-lint.ts" },
        workspaces: { catalog, packages: ["apps/*"] },
      }),
    );
    const result = await runSetup();
    expect(result.code).toBe(0);
    const manifest = await Bun.file(join(project, "package.json")).json();
    expect(manifest.workspaces).toEqual({ catalog, packages: ["apps/*", "packages/*", "tools"] });
    expect(manifest.scripts.lint).toBe("bun custom-lint.ts");
  });

  test("fails when dependency installation fails", async () => {
    const result = await runSetup("1");
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("install failed: Install dependencies and development tools");
    expect(result.stdout).not.toContain("Monorepo setup completed");
    expect(result.stdout).not.toContain("Running lint");
  });

  test("scaffolds a type check and pre-commit hook that run in a fresh repository", async () => {
    expect((await runSetup()).code).toBe(0);
    writeFileSync(join(project, "index.ts"), "export const ready: boolean = true;\n");
    const lefthook = Bun.YAML.parse(readFileSync(join(project, "lefthook.yml"), "utf8")) as {
      "pre-commit": { commands: { typecheck: { run: string } } };
    };
    const hook = lefthook["pre-commit"].commands.typecheck.run;
    expect(hook).toBe("bun run typecheck");

    const child = Bun.spawn([process.execPath, "run", "typecheck"], { cwd: project, stderr: "pipe", stdout: "pipe" });
    const [exitCode, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);
    expect(exitCode, stderr).toBe(0);
  });

  test("scaffolds a fork-safe pinned CI workflow and ignores every local env file", async () => {
    expect((await runSetup()).code).toBe(0);
    const workflow = Bun.YAML.parse(readFileSync(join(project, ".github/workflows/ci.yml"), "utf8")) as {
      env: { BUN_VERSION: string };
      jobs: Record<string, { steps: { uses?: string; with?: Record<string, string> }[] }>;
    };
    expect(workflow.env.BUN_VERSION).toBe(Bun.version);
    for (const job of Object.values(workflow.jobs)) {
      const checkout = job.steps.find((step) => step.uses?.startsWith("actions/checkout"))?.with;
      const setup = job.steps.find((step) => step.uses === "./tools/github/setup")?.with;
      expect(checkout?.ref).toContain("github.event.pull_request.head.sha");
      expect(checkout?.repository).toContain("github.event.pull_request.head.repo.full_name");
      expect(setup?.["bun-version"]).toMatch(/^\$\{\{ env\.BUN_VERSION \}\}$/);
    }
    const ignored = await Bun.$`git init -q && git check-ignore .env .env.local .env.production .env.example`
      .cwd(project)
      .quiet()
      .nothrow();
    expect(ignored.stdout.toString().split("\n").filter(Boolean)).toEqual([".env", ".env.local", ".env.production"]);
  });
});
