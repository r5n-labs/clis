import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { runProcess } from "./test-support";
import { STEP_SHELL } from "./workflow-steps";

type VersionFile = { path: string; pattern: string };
type Unit = { members: string[]; root: string; versionFiles: VersionFile[] };
type WorkflowStep = { env?: Record<string, string>; if?: string; name?: string; run?: string };
type Workflow = { jobs: Record<string, { steps: WorkflowStep[] }> };

const REPOSITORY_ROOT = join(import.meta.dir, "../..");
const EXECUTABLE_MODE = 0o755;
const TOOLCHAIN = "1.2.3";
const OTHER_VERSIONS = ["**/*.md", "**/*_tests.blood", "fixtures/**", "scripts/**"];
const PINNED_ALPINE = /^alpine:\d+\.\d+@sha256:[0-9a-f]{64}$/;
const UNSUPPORTED =
  "atlas: unsupported platform Linux x86_64 without the glibc loader /lib64/ld-linux-x86-64.so.2; Atlas runs on macOS arm64, Linux x64 (glibc) and Linux arm64 (glibc)";
const NOT_INSTALLED = "atlas: the package @r5n/atlas-linux-x64 for Linux x86_64 is not installed";
const read = (path: string) => readFileSync(join(REPOSITORY_ROOT, path), "utf8");
const { units } = JSON.parse(read(".sisyphus/config.json")) as { units: Record<string, Unit> };
const bloodSteps = (Bun.YAML.parse(read(".github/workflows/ci.yml")) as Workflow).jobs.blood?.steps ?? [];

let fixture: string;

beforeEach(() => {
  fixture = mkdtempSync(join(tmpdir(), "r5n-repository-units-"));
  mkdirSync(join(fixture, "bin"));
});

afterEach(() => {
  rmSync(fixture, { force: true, recursive: true });
});

function shim(name: string, script: string): string {
  const path = join(fixture, "bin", name);
  writeFileSync(path, `#!/bin/sh\n${script}\n`);
  chmodSync(path, EXECUTABLE_MODE);
  return path;
}

const shimmedPath = () => `${join(fixture, "bin")}:${process.env.PATH}`;

describe.each(Object.entries(units))("the release unit %s of this repository", (_id, unit) => {
  const launcher = unit.members.at(-1) ?? "";
  const { version } = JSON.parse(read(launcher)) as { version: string };

  test("declares every file under its root that records its version", async () => {
    const excluded = OTHER_VERSIONS.map((glob) => `:(exclude,glob)${unit.root}/${glob}`);
    const listed = await runProcess(["git", "grep", "-lF", "-e", `"${version}"`, "--", unit.root, ...excluded], {
      cwd: REPOSITORY_ROOT,
    });
    const declared = [...unit.members, ...unit.versionFiles.map((file) => file.path)];
    expect(listed.stdout.split("\n").filter(Boolean).sort()).toEqual(declared.sort());
  });

  test.each(unit.versionFiles)("finds its version exactly once in $path", ({ path, pattern }) => {
    const matches = [...read(path).matchAll(new RegExp(pattern, "gm"))];
    expect(matches.map((match) => match[1])).toEqual([version]);
  });
});

describe("the atlas release build", () => {
  beforeEach(() => {
    for (const path of ["atlas/release.conf", "atlas/scripts/build-release.sh", "tools/blood/build-release.sh"])
      cpSync(join(REPOSITORY_ROOT, path), join(fixture, path), { recursive: true });
    writeFileSync(join(fixture, "workspace.blood"), `Workspace {\n    toolchain: "${TOOLCHAIN}"\n}\n`);
  });

  test.each([
    { cpu: "generic", machine: "x86_64", os: "Linux" },
    { cpu: "default", machine: "aarch64", os: "Linux" },
    { cpu: "default", machine: "arm64", os: "Darwin" },
  ])("targets the $cpu CPU on $os $machine", async ({ cpu, machine, os }) => {
    shim("uname", `if [ "$1" = "-s" ]; then echo ${os}; else echo ${machine}; fi`);
    const blood = shim(
      "blood",
      `if [ "$1" = "--version" ]; then echo "blood ${TOOLCHAIN}"; exit; fi\nwhile [ "$1" != "-o" ]; do shift; done\nprintf %s "\${BLOOD_CPU:-default}" > "$2"`,
    );
    const output = join(fixture, "atlas-binary");
    const { BLOOD_CPU: _, ...inherited } = process.env;
    const result = await runProcess(["sh", join(fixture, "atlas/scripts/build-release.sh"), output], {
      env: { ...inherited, BLOOD: blood, PATH: shimmedPath() },
    });
    expect(result.exitCode, result.stderr).toBe(0);
    expect(readFileSync(output, "utf8")).toBe(cpu);
  });
});

describe("the Blood CI job on Linux", () => {
  const alpine = bloodSteps.find((step) => step.name === "Check that the launcher refuses Alpine");
  const oldCpu = bloodSteps.find((step) => step.name === "Run the release binary on a CPU without AVX");

  test.each([
    { exitCode: 0, launcher: 1, message: UNSUPPORTED },
    { exitCode: 1, launcher: 1, message: NOT_INSTALLED },
    { exitCode: 1, launcher: 0, message: UNSUPPORTED },
  ])(
    "exits $exitCode when the launcher exits $launcher on Alpine with: $message",
    async ({ exitCode, launcher, message }) => {
      expect(alpine?.if).toBe("runner.os == 'Linux'");
      expect(alpine?.env?.ALPINE_IMAGE).toMatch(PINNED_ALPINE);
      const pulled = join(fixture, "pulled");
      shim(
        "docker",
        `if [ "$1" = pull ]; then touch '${pulled}'; exit; fi\n[ -e '${pulled}' ] || echo "Unable to find image locally" >&2\necho '${message}' >&2\nexit ${launcher}`,
      );
      const result = await runProcess([...STEP_SHELL, alpine?.run ?? ""], {
        env: { ...process.env, ...alpine?.env, PATH: shimmedPath() },
      });
      expect(result.exitCode, result.stdout).toBe(exitCode);
    },
  );

  test("runs the linux-x64 release binary on an emulated CPU without AVX, after building it", () => {
    expect(oldCpu?.if).toBe("runner.os == 'Linux' && runner.arch == 'X64'");
    expect(oldCpu?.run).toContain('qemu-x86_64 -cpu qemu64 "$RUNNER_TEMP/atlas-release/atlas-linux-x64"');
    const build = bloodSteps.findIndex((step) => step.run?.includes("sh atlas/scripts/build-release.sh"));
    expect(build).toBeGreaterThan(0);
    expect(oldCpu && bloodSteps.indexOf(oldCpu)).toBeGreaterThan(build);
  });
});
