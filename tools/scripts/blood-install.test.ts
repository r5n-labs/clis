import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runProcess } from "./test-support";

type Step = {
  env?: Record<string, string>;
  name?: string;
  run?: string;
  uses?: string;
  with?: Record<string, string>;
  "working-directory"?: string;
};
type Job = {
  name?: string;
  "runs-on"?: string;
  steps: Step[];
  strategy?: { "fail-fast"?: boolean; matrix?: Record<string, unknown> };
  "timeout-minutes"?: number;
};

const EXECUTABLE_MODE = 0o755;
const REPOSITORY_ROOT = join(import.meta.dir, "../..");
const INSTALL_SCRIPT = join(REPOSITORY_ROOT, "tools/github/blood/install.sh");
const PINNED_TOOLCHAIN = /^ *toolchain: *"(.*)" *$/m;
const WORKSPACE = readFileSync(join(REPOSITORY_ROOT, "workspace.blood"), "utf8");
const PINNED_VERSION = PINNED_TOOLCHAIN.exec(WORKSPACE)?.[1];
const PINNED_ARCHIVE = /^ {2}"([^"]+)"\)$/gm;
const PINNED_HOSTS = ["Darwin arm64", "Linux x86_64", "Linux aarch64"];
const LOCKED_REF = /^ *ref: "(.*)"$/gm;
const QUOTED = /"([^"]+)"/g;
const MEMBERS = [...(/^ *members: \[(.*)\]$/m.exec(WORKSPACE)?.[1] ?? "").matchAll(QUOTED)].map(
  (match) => match[1] ?? "",
);
const UNPINNED_VERSION = "0.0.1";
const SHA256_HEX = /[0-9a-f]{64}/;
const uname = (flag: string) => Bun.spawnSync(["uname", flag]).stdout.toString().trim();
const readYaml = (path: string) => Bun.YAML.parse(readFileSync(join(REPOSITORY_ROOT, path), "utf8"));
const ciJobs = (readYaml(".github/workflows/ci.yml") as { jobs: Record<string, Job> }).jobs;
const bloodAction = readYaml("tools/github/blood/action.yml") as { runs: { steps: Step[] } };
const ariVerifySteps = ciJobs["ari-verify"]?.steps ?? [];
const linuxTestSteps = ciJobs["linux-test"]?.steps ?? [];
const BLOOD_ACTION = "./tools/github/blood";
const SETUP_ACTION = "./tools/github/setup";
const FETCH_STEP = "Fetch the Blood dependencies";
const NPM_STEP = "Install npm 11";
const BLOOD_RUNNERS = ["macos-15", "ubuntu-24.04", "ubuntu-24.04-arm"];
const BLOOD_COMMANDS = [
  "sh clikit/scripts/test.sh",
  "sh atlas/scripts/test.sh",
  "sh hydra/scripts/test.sh",
  "sh sisyphus/scripts/test.sh",
  "sh argus/scripts/test.sh",
  "sh ariadne/scripts/test.sh",
  "sh atlas/scripts/launcher-test.sh",
  "sh sisyphus/scripts/launcher-test.sh",
  "sh hydra/scripts/launcher-test.sh",
  "sh argus/scripts/launcher-test.sh",
  "sh ariadne/scripts/launcher-test.sh",
  "sh ariadne/scripts/entry-test.sh bun",
  "sh atlas/scripts/build-release.sh",
  "sh sisyphus/scripts/build-release.sh",
  "sh hydra/scripts/build-release.sh",
  "sh argus/scripts/build-release.sh",
  "sh ariadne/scripts/build-release.sh",
  "sh argus/scripts/smoke-test.sh",
  "sh ariadne/scripts/smoke-test.sh",
  "sh hydra/scripts/upgrade-test.sh",
  "sh argus/scripts/upgrade-test.sh",
  "sh ariadne/scripts/upgrade-test.sh",
  "sh atlas/scripts/pack.sh --binaries",
  "sh sisyphus/scripts/pack.sh --binaries",
  "sh hydra/scripts/pack.sh --binaries",
  "sh argus/scripts/pack.sh --binaries",
  "sh ariadne/scripts/pack.sh --binaries",
];
const bloodJob = ciJobs.blood;
const bloodSteps = bloodJob?.steps ?? [];
const EXPRESSION_OPENING = "$" + "{{";
const expression = (body: string) => `\${{ ${body} }}`;
function findStep(steps: Step[], name: string): Step {
  const step = steps.find((candidate) => candidate.name === name);
  if (step === undefined) throw new Error(`Missing step ${name}`);
  return step;
}
const HOST = `${uname("-s")} ${uname("-m")}`;

let fixture: string;
let home: string;
let bin: string;

beforeEach(() => {
  fixture = mkdtempSync(join(tmpdir(), "r5n-blood-install-"));
  home = join(fixture, "home");
  bin = join(fixture, "bin");
  mkdirSync(home);
  mkdirSync(bin);
  writeFileSync(
    join(bin, "curl"),
    [
      "#!/bin/sh",
      'printf "%s\\n" "$*" >> "$CURL_CALLS"',
      'while [ $# -gt 0 ]; do if [ "$1" = "-o" ]; then cp "$FAKE_ARCHIVE" "$2"; fi; shift; done',
      "",
    ].join("\n"),
  );
  chmodSync(join(bin, "curl"), EXECUTABLE_MODE);
});

afterEach(() => {
  rmSync(fixture, { force: true, recursive: true });
});

function pinnedDigest(version: string): string {
  const script = readFileSync(INSTALL_SCRIPT, "utf8");
  const block = script.split(`"${version} ${HOST}")`)[1];
  const digest = block?.match(SHA256_HEX)?.[0];
  if (digest === undefined) throw new Error(`install.sh pins no archive for ${version} on ${HOST}`);
  return digest;
}

function fakeBlood(directory: string, version: string): void {
  mkdirSync(join(directory, "std-store"), { recursive: true });
  writeFileSync(join(directory, "std-store/sysroot.k2"), "sysroot\n");
  writeFileSync(join(directory, "blood"), `#!/bin/sh\necho "blood ${version} (fixture)"\n`);
  chmodSync(join(directory, "blood"), EXECUTABLE_MODE);
}

async function fakeArchive(version: string): Promise<string> {
  const contents = join(fixture, "archive");
  fakeBlood(contents, version);
  const archive = join(fixture, "blood.tar.gz");
  await Bun.$`tar -czf ${archive} -C ${contents} .`.quiet();
  return archive;
}

async function install(version: string, archive: string) {
  const calls = join(fixture, "curl-calls");
  const githubPath = join(fixture, "github-path");
  writeFileSync(calls, "");
  writeFileSync(githubPath, "");
  const result = await runProcess(["sh", INSTALL_SCRIPT], {
    env: {
      BLOOD_VERSION: version,
      CURL_CALLS: calls,
      FAKE_ARCHIVE: archive,
      GITHUB_PATH: githubPath,
      HOME: home,
      PATH: `${bin}:/usr/bin:/bin`,
      RUNNER_TEMP: fixture,
    },
  });
  return { ...result, calls: readFileSync(calls, "utf8"), githubPath: readFileSync(githubPath, "utf8") };
}

describe("tools/github/blood/install.sh", () => {
  if (PINNED_VERSION === undefined) throw new Error("workspace.blood pins no toolchain");

  test("pins the archives of the workspace's toolchain and of no other release", () => {
    const pinned = [...readFileSync(INSTALL_SCRIPT, "utf8").matchAll(PINNED_ARCHIVE)].map((match) => match[1]);
    expect(pinned).toEqual(PINNED_HOSTS.map((host) => `${PINNED_VERSION} ${host}`));
  });

  test("no workspace member pins a toolchain or locks packages of its own", () => {
    expect(MEMBERS).toEqual(["clikit", "atlas", "sisyphus", "hydra", "argus", "ariadne"]);
    for (const member of MEMBERS) {
      const manifest = readFileSync(join(REPOSITORY_ROOT, member, "package.blood"), "utf8");
      expect(manifest, member).not.toMatch(PINNED_TOOLCHAIN);
      expect(existsSync(join(REPOSITORY_ROOT, member, "package.lock")), member).toBe(false);
    }
  });

  test("the workspace locks Blood's own packages at the tag of its toolchain", () => {
    const lock = readFileSync(join(REPOSITORY_ROOT, "package.lock"), "utf8");
    const refs = [...lock.matchAll(LOCKED_REF)].map((match) => match[1]);
    expect(refs.length).toBeGreaterThan(0);
    expect(new Set(refs)).toEqual(new Set([`refs/tags/v${PINNED_VERSION}`]));
  });

  test("refuses an archive whose SHA-256 is not the committed pin, and extracts nothing", async () => {
    const result = await install(PINNED_VERSION, await fakeArchive(PINNED_VERSION));

    expect(result.exitCode).toBe(1);
    expect(result.calls).toContain(`/releases/download/v${PINNED_VERSION}/blood-${PINNED_VERSION}-`);
    expect(result.calls).toContain("--proto =https");
    expect(result.stderr).toContain(`SHA-256 mismatch for blood-${PINNED_VERSION}-`);
    expect(result.stderr).toContain(`expected ${pinnedDigest(PINNED_VERSION)}`);
    expect(existsSync(join(home, ".blood"))).toBe(false);
    expect(result.githubPath).toBe("");
    expect(readdirSync(fixture).filter((entry) => entry.startsWith("blood-download."))).toEqual([]);
  });

  test("reuses a restored toolchain that recorded the pinned digest, without a download", async () => {
    const toolchain = join(home, ".blood/toolchains", `v${PINNED_VERSION}`);
    fakeBlood(toolchain, PINNED_VERSION);
    writeFileSync(join(toolchain, ".archive-sha256"), `${pinnedDigest(PINNED_VERSION)}\n`);

    const result = await install(PINNED_VERSION, join(fixture, "no-archive"));

    expect(result.exitCode, result.stderr).toBe(0);
    expect(result.calls).toBe("");
    expect(readlinkSync(join(home, ".blood/default"))).toBe(`toolchains/v${PINNED_VERSION}`);
    expect(readlinkSync(join(home, ".blood/bin/blood"))).toBe("../default/blood");
    expect(result.githubPath).toBe(`${join(home, ".blood/bin")}\n`);
  });

  test("downloads again over a restored toolchain whose recorded digest is not the pin, and keeps it on a mismatch", async () => {
    const toolchain = join(home, ".blood/toolchains", `v${PINNED_VERSION}`);
    fakeBlood(toolchain, PINNED_VERSION);
    writeFileSync(join(toolchain, ".archive-sha256"), "stale\n");

    const result = await install(PINNED_VERSION, await fakeArchive(PINNED_VERSION));

    expect(result.exitCode).toBe(1);
    expect(result.calls).not.toBe("");
    expect(readFileSync(join(toolchain, ".archive-sha256"), "utf8")).toBe("stale\n");
    expect(existsSync(join(home, ".blood/bin"))).toBe(false);
  });

  test("fails on a version it has no pin for, naming the file to update, before any download", async () => {
    const result = await install(UNPINNED_VERSION, await fakeArchive(UNPINNED_VERSION));

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain(`no pinned Blood archive for ${UNPINNED_VERSION}`);
    expect(result.stderr).toContain("tools/github/blood/install.sh");
    expect(result.calls).toBe("");
  });
});

describe("repository Blood job", () => {
  test("runs on macOS arm64, Linux x64 and Linux arm64, each to the end, within a time limit", () => {
    expect(bloodJob?.name).toBe(`Blood (${expression("matrix.os")})`);
    expect(bloodJob?.["runs-on"]).toBe(expression("matrix.os"));
    expect(bloodJob?.strategy).toEqual({ "fail-fast": false, matrix: { os: BLOOD_RUNNERS } });
    expect(Number.isInteger(bloodJob?.["timeout-minutes"])).toBe(true);
  });

  test("installs Blood, fetches its dependencies, checks every member at the root, then tests clikit and the CLIs, builds the release binary and dry-runs the npm packages in order", () => {
    const install = bloodSteps.findIndex((step) => step.uses === BLOOD_ACTION);
    const fetch = bloodSteps.findIndex((step) => step.name === FETCH_STEP);
    const check = bloodSteps.findIndex((step) => step.run?.includes("blood check"));
    expect(install).toBeGreaterThan(0);
    expect(fetch).toBeGreaterThan(install);
    expect(bloodSteps[fetch]).toEqual(findStep(ariVerifySteps, FETCH_STEP));
    expect(check).toBeGreaterThan(fetch);
    expect(bloodSteps[check]).not.toHaveProperty("working-directory");
    expect(bloodSteps[check]?.run?.split("\n").filter(Boolean)).toEqual(["blood check", "blood lint"]);
    const positions = BLOOD_COMMANDS.map((command) => bloodSteps.findIndex((step) => step.run?.includes(command)));
    expect(positions.every((position) => position > check)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(bloodSteps.at(-1)?.uses?.startsWith("actions/upload-artifact@")).toBe(true);
  });

  test("gives the sisyphus tests the workspace and the npm that Linux Tests uses", () => {
    const setup = bloodSteps.findIndex((step) => step.uses === SETUP_ACTION);
    const npm = bloodSteps.findIndex((step) => step.name === NPM_STEP);
    const tests = bloodSteps.findIndex((step) => step.run?.includes("sh sisyphus/scripts/test.sh"));
    expect(setup).toBeGreaterThan(0);
    expect(npm).toBeGreaterThan(setup);
    expect(tests).toBeGreaterThan(npm);
    expect(bloodSteps[npm]).toEqual(findStep(linuxTestSteps, NPM_STEP));
  });
});

describe("Blood installation in the blood action", () => {
  const cache = bloodAction.runs.steps.find((step) => step.uses?.startsWith("actions/cache@"));
  const install = findStep(bloodAction.runs.steps, "Install Blood");

  test("caches ~/.blood under the pinned version and the runner's platform with the GitHub-owned cache action", () => {
    const uses = bloodAction.runs.steps.flatMap((step) => (step.uses ? [step.uses.split("@")[0]] : []));
    expect(uses).toEqual(["actions/cache"]);
    expect(cache?.with?.path).toBe("~/.blood");
    for (const part of ["steps.pin.outputs.version", "runner.os", "runner.arch"]) {
      expect(cache?.with?.key).toContain(expression(part));
    }
  });

  test("runs the committed install script with the pinned version passed through env", () => {
    expect(install?.env?.BLOOD_VERSION).toBe(expression("steps.pin.outputs.version"));
    expect(install?.run).toBe('sh "$GITHUB_ACTION_PATH/install.sh"');
    for (const step of bloodAction.runs.steps) expect(step.run ?? "", step.name).not.toContain(EXPRESSION_OPENING);
  });
});
