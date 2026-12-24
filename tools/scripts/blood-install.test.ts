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

const EXECUTABLE_MODE = 0o755;
const REPOSITORY_ROOT = join(import.meta.dir, "../..");
const INSTALL_SCRIPT = join(REPOSITORY_ROOT, "tools/github/blood/install.sh");
const PINNED_TOOLCHAIN = /^ *toolchain: *"(.*)" *$/m;
const PINNED_VERSION = PINNED_TOOLCHAIN.exec(readFileSync(join(REPOSITORY_ROOT, "atlas/package.blood"), "utf8"))?.[1];
const UNPINNED_VERSION = "0.0.1";
const SHA256_HEX = /[0-9a-f]{64}/;
const uname = (flag: string) => Bun.spawnSync(["uname", flag]).stdout.toString().trim();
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
  if (PINNED_VERSION === undefined) throw new Error("atlas/package.blood pins no toolchain");

  test("pins the archives of every Blood package's toolchain", () => {
    for (const file of ["atlas/package.blood", "sisyphus/package.blood"]) {
      const version = PINNED_TOOLCHAIN.exec(readFileSync(join(REPOSITORY_ROOT, file), "utf8"))?.[1];
      expect(version, file).toBeDefined();
      expect(pinnedDigest(version as string), file).toMatch(SHA256_HEX);
    }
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
