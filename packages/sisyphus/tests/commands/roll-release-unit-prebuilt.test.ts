import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type ConfigManager, Exit } from "@r5n/cli-core";
import { git } from "@r5n/cli-core/testing";
import { getReleaseMetadataPaths, hashReleasePlan, hashReleaseSource } from "../../src/services/ReleaseSource";
import { ReleaseLedger } from "../../src/services/release-ledger";
import { StoneManager } from "../../src/services/StoneManager";
import type { ReleaseUnitConfig, SisyphusConfig } from "../../src/types";
import { type NpmRegistryServer, type Packument, serveNpmRegistry } from "../helpers/npm-registry";
import { commitPaths, type Fixture, makeConfig, releaseFixtureFactory } from "../helpers/release-orchestrator";
import { runRoll, runRollJson } from "../helpers/roll";

const HTTP_CREATED = 201;
const HTTP_NOT_FOUND = 404;
const HTTP_SERVER_ERROR = 500;
const OLD = "0.9.0";
const NEW = "0.9.1";
const LAUNCHER = "@fixture/atlas";
const DARWIN = "@fixture/atlas-darwin-arm64";
const LINUX = "@fixture/atlas-linux-x64";
const MEMBERS = [DARWIN, LINUX, LAUNCHER];
const PLATFORMS = ["atlas-darwin-arm64", "atlas-linux-x64"];
const DARWIN_FILE = "atlas/npm/atlas-darwin-arm64/package.json";
const LINUX_FILE = "atlas/npm/atlas-linux-x64/package.json";
const LAUNCHER_FILE = "atlas/npm/atlas/package.json";
const TARBALLS = "atlas/.build/npm/tarballs";
const PACK_SCRIPT = "atlas/scripts/pack.sh";
const UNIT_STONE_FILE = ".sisyphus/stones/0002-atlasatl.json";
const PACK_RUNS = ".git/pack-runs";
const MEMBER_BUILDS = ".git/member-builds";
const ROOT_BUILDS = ".git/root-builds";
const NPM_ONLY = { changelog: false, createRelease: false, npm: true, push: false, tags: false };
const REFUSAL_HINT =
  "Fix units.atlas.prebuilt so its command writes one tarball per member at the release version; nothing was recorded or published";

const PACK_SCRIPT_SOURCE = `#!/bin/sh
set -eu
mode="\${1:-}"
echo run >> ${PACK_RUNS}
if [ "$mode" = fail ]; then echo "pack failed on purpose" >&2; exit 3; fi
if [ "$mode" = dirty ]; then echo changed >> atlas/README.md; fi
out=atlas/.build/npm
mkdir -p "$out/tarballs"
for dir in atlas/npm/*/; do
  name=$(basename "$dir")
  if [ "$mode" = skip-linux ] && [ "$name" = atlas-linux-x64 ]; then continue; fi
  rm -rf "$out/stage-$name"
  cp -R "$dir" "$out/stage-$name"
  if [ "$name" != atlas ]; then
    mkdir -p "$out/stage-$name/bin"
    cp "$SIS_PREBUILT_DIR/$name" "$out/stage-$name/bin/atlas"
  fi
  if [ "$mode" = stale-pin ] && [ "$name" = atlas ]; then
    sed 's|"${LINUX}": "${NEW}"|"${LINUX}": "${OLD}"|' "$dir/package.json" > "$out/stage-$name/package.json"
  fi
  (cd "$out/stage-$name" && npm pack --ignore-scripts --pack-destination ../tarballs > /dev/null)
done
if [ "$mode" = duplicate-linux ]; then
  cp "$out/tarballs/fixture-atlas-linux-x64-${NEW}.tgz" "$out/tarballs/copy-of-linux.tgz"
fi
if [ "$mode" = stray ]; then
  mkdir -p "$out/stage-other"
  printf '{"name":"@fixture/other","version":"${NEW}"}' > "$out/stage-other/package.json"
  (cd "$out/stage-other" && npm pack --ignore-scripts --pack-destination ../tarballs > /dev/null)
fi
`;

type Registry = NpmRegistryServer & { published: string[] };

function writeFile(root: string, file: string, content: string): void {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), content);
}

function writeJson(root: string, file: string, value: unknown): void {
  writeFile(root, file, `${JSON.stringify(value, null, 2)}\n`);
}

function startRegistry(root: string, rejectOnce: readonly string[] = []): Registry {
  const packuments = new Map<string, Packument>();
  const published: string[] = [];
  const rejected = new Set<string>();
  const server = serveNpmRegistry(root, async (request) => {
    const name = decodeURIComponent(new URL(request.url).pathname.slice(1));
    if (request.method === "PUT") {
      if (rejectOnce.includes(name) && !rejected.has(name)) {
        rejected.add(name);
        return Response.json({ error: "registry unavailable" }, { status: HTTP_SERVER_ERROR });
      }
      const { _attachments: _, ...packument } = (await request.json()) as Packument & { _attachments: unknown };
      packuments.set(name, packument);
      published.push(name);
      return Response.json({ ok: true }, { status: HTTP_CREATED });
    }
    const stored = packuments.get(name);
    return stored ? Response.json(stored) : Response.json({ error: "not found" }, { status: HTTP_NOT_FOUND });
  });
  return { ...server, published };
}

function lineCount(root: string, file: string): number {
  const path = join(root, file);
  return existsSync(path) ? readFileSync(path, "utf8").split("\n").filter(Boolean).length : 0;
}

describe("prebuilt release unit artifacts", () => {
  const setupFixture = releaseFixtureFactory();
  const originalPrebuilt = process.env.SIS_PREBUILT_DIR;
  let fixture: Fixture;
  let config: ConfigManager<SisyphusConfig>;
  let prebuilt: string;
  let registry: Registry | undefined;

  beforeEach(() => {
    prebuilt = mkdtempSync(join(tmpdir(), "sisyphus-prebuilt-"));
    for (const platform of PLATFORMS) writeFileSync(join(prebuilt, platform), `binary for ${platform}\n`);
    process.env.SIS_PREBUILT_DIR = prebuilt;
  });

  afterEach(() => {
    registry?.stop();
    registry = undefined;
    if (originalPrebuilt === undefined) delete process.env.SIS_PREBUILT_DIR;
    else process.env.SIS_PREBUILT_DIR = originalPrebuilt;
    rmSync(prebuilt, { force: true, recursive: true });
  });

  async function setupUnit(mode?: string): Promise<void> {
    fixture = await setupFixture(false);
    const { root } = fixture;
    const memberBuild = { build: `echo run >> ../../../${MEMBER_BUILDS}` };
    writeJson(root, DARWIN_FILE, { cpu: ["arm64"], name: DARWIN, os: ["darwin"], scripts: memberBuild, version: OLD });
    writeJson(root, LINUX_FILE, { cpu: ["x64"], name: LINUX, os: ["linux"], scripts: memberBuild, version: OLD });
    writeJson(root, LAUNCHER_FILE, {
      bin: { atlas: "bin/atlas" },
      name: LAUNCHER,
      optionalDependencies: { [DARWIN]: OLD, [LINUX]: OLD },
      scripts: memberBuild,
      version: OLD,
    });
    writeFile(root, "atlas/npm/atlas/bin/atlas", "#!/bin/sh\nexit 0\n");
    writeFile(root, "atlas/README.md", "# Atlas\n");
    writeFile(root, PACK_SCRIPT, PACK_SCRIPT_SOURCE);
    writeFile(root, ".gitignore", "atlas/.build/\n");
    writeJson(root, UNIT_STONE_FILE, { id: "0002-atlasatl", message: "Fix atlas", patch: [LAUNCHER] });
    const unit: ReleaseUnitConfig = {
      members: [DARWIN_FILE, LINUX_FILE, LAUNCHER_FILE],
      prebuilt: {
        command: mode ? ["sh", PACK_SCRIPT, mode] : ["sh", PACK_SCRIPT],
        outputs: ["atlas/.build/**"],
        tarballs: TARBALLS,
      },
      root: "atlas",
      versionFiles: [],
    };
    config = makeConfig(root, { root: [["sh", "-c", `echo run >> ${ROOT_BUILDS}`]] });
    config.set("units", { atlas: unit });
    await commitPaths(root, "add the atlas unit", "-A");
  }

  test("publishes every member from one run of the prebuilt command, launcher last, without building members", async () => {
    await setupUnit();
    writeFile(fixture.root, "atlas/.build/stale.txt", "left by an earlier pack\n");
    registry = startRegistry(fixture.root);

    await runRoll(config, NPM_ONLY);

    expect(registry.published).toEqual(MEMBERS);
    expect(lineCount(fixture.root, PACK_RUNS)).toBe(1);
    expect(lineCount(fixture.root, MEMBER_BUILDS)).toBe(0);
    expect(lineCount(fixture.root, ROOT_BUILDS)).toBe(0);
    expect(existsSync(join(fixture.root, "atlas/.build/stale.txt"))).toBe(false);
    expect(await ReleaseLedger.loadActive(fixture.root)).toBeNull();
  });

  test("stops before the launcher when the second platform member fails and resumes without packing again", async () => {
    await setupUnit();
    registry = startRegistry(fixture.root, [LINUX]);

    await expect(runRoll(config, NPM_ONLY)).rejects.toThrow("Release incomplete after npm publication began");

    expect(registry.published).toEqual([DARWIN]);
    const npm = (await ReleaseLedger.loadActive(fixture.root))?.data.operations.npm;
    expect([npm?.[DARWIN]?.state, npm?.[LINUX]?.state, npm?.[LAUNCHER]?.state]).toEqual([
      "completed",
      "started",
      "pending",
    ]);

    const { error, reports } = await runRollJson(makeConfig(fixture.root), { resume: true });

    expect(error).toBeNull();
    expect(reports[0]).toMatchObject({ mode: "resume", status: "completed" });
    expect(registry.published).toEqual(MEMBERS);
    expect(lineCount(fixture.root, PACK_RUNS)).toBe(1);
  });

  test.each([
    { message: `produced no tarball for ${LINUX}@${NEW} in ${TARBALLS}`, mode: "skip-linux" },
    { message: `produced 2 tarballs for ${LINUX}@${NEW} in ${TARBALLS}`, mode: "duplicate-linux" },
    { message: `produced ${TARBALLS}/fixture-other-${NEW}.tgz, which is not a member at ${NEW}`, mode: "stray" },
    { message: `packed ${LAUNCHER} with optionalDependencies.${LINUX} at ${OLD}, expected ${NEW}`, mode: "stale-pin" },
  ])("refuses tarballs that do not match the members ($mode)", async ({ message, mode }) => {
    await setupUnit(mode);
    registry = startRegistry(fixture.root);

    const { error } = await runRollJson(config, NPM_ONLY);

    expect(error).toBeInstanceOf(Exit);
    expect((error as Exit)._tag).toBe("ReleaseUnitTarballMismatch");
    expect((error as Exit).message).toBe(`Release unit atlas ${message}`);
    expect((error as Exit).hint).toBe(REFUSAL_HINT);
    expect(registry.published).toEqual([]);
    expect((await ReleaseLedger.loadActive(fixture.root))?.data.artifacts ?? {}).toEqual({});
  });

  test.each([
    {
      message:
        "Failed to run the prebuilt command of release unit atlas: sh atlas/scripts/pack.sh fail exited with code 3",
      mode: "fail",
    },
    { message: "Prebuilt command of release unit atlas changed repository source files", mode: "dirty" },
  ])("refuses a prebuilt command that fails or changes source ($mode)", async ({ message, mode }) => {
    await setupUnit(mode);
    registry = startRegistry(fixture.root);

    const { error } = await runRollJson(config, NPM_ONLY);

    expect(String((error as Error).message)).toContain(message);
    expect(registry.published).toEqual([]);
    expect((await ReleaseLedger.loadActive(fixture.root))?.data.artifacts ?? {}).toEqual({});
  });

  test("refuses a tracked file under the unit's declared outputs", async () => {
    await setupUnit();
    writeFile(fixture.root, "atlas/.build/keep", "tracked\n");
    await Bun.$`git add -f atlas/.build/keep`.quiet();
    await Bun.$`git commit -q -m ${"track a build output"}`.quiet();
    const head = await git(fixture.root, "rev-parse", "HEAD");

    const { error } = await runRollJson(config, NPM_ONLY);

    expect((error as Error).message).toBe("Declared build output atlas/.build/keep is tracked by Git");
    expect(await git(fixture.root, "rev-parse", "HEAD")).toBe(head);
  });

  test("blocks the dry run and the roll of a unit without a prebuilt directory", async () => {
    await setupUnit();
    delete process.env.SIS_PREBUILT_DIR;
    const head = await git(fixture.root, "rev-parse", "HEAD");

    const dryRun = await runRollJson(config, { ...NPM_ONLY, dryRun: true });
    const roll = await runRollJson(config, NPM_ONLY);
    process.env.SIS_PREBUILT_DIR = join(prebuilt, "missing");
    const missing = await runRollJson(config, NPM_ONLY);

    const issue = {
      hint: "Download the unit's binaries and export SIS_PREBUILT_DIR before publishing",
      message: "Release unit atlas needs SIS_PREBUILT_DIR to name a directory of prebuilt binaries",
    };
    expect(dryRun.exitCode).toBe(1);
    expect(dryRun.reports[0]).toMatchObject({ blockers: [issue], status: "blocked" });
    for (const { error } of [roll, missing]) {
      expect(error).toBeInstanceOf(Exit);
      expect((error as Exit)._tag).toBe("PrebuiltDirectoryMissing");
      expect(error).toMatchObject(issue);
    }
    expect(await git(fixture.root, "rev-parse", "HEAD")).toBe(head);
  });

  test("blocks publish-only of a unit without a prebuilt directory", async () => {
    await setupUnit();
    const manager = new StoneManager(config);
    const stones = await manager.list();
    const timestamp = await manager.archive(stones);
    writeJson(fixture.root, "packages/foo/package.json", { name: "@fixture/foo", private: true, version: "1.0.1" });
    for (const [file, name] of [
      [DARWIN_FILE, DARWIN],
      [LINUX_FILE, LINUX],
    ] as const) {
      writeJson(fixture.root, file, { name, version: NEW });
    }
    writeJson(fixture.root, LAUNCHER_FILE, {
      name: LAUNCHER,
      optionalDependencies: { [DARWIN]: NEW, [LINUX]: NEW },
      version: NEW,
    });
    const plan = {
      packages: {
        "@fixture/foo": { newVersion: "1.0.1", oldVersion: "1.0.0" },
        [LAUNCHER]: { newVersion: NEW, oldVersion: OLD },
      },
      sourceHash: await hashReleaseSource(...getReleaseMetadataPaths(config)),
      stoneIds: stones.map((stone) => stone.id),
      timestamp,
    };
    const stoneJson = stones.map((stone) => stone.toJson());
    config.set("currentRelease", { ...plan, planHash: hashReleasePlan(plan, stoneJson) });
    await commitPaths(fixture.root, "prepare the atlas release", "-A");
    delete process.env.SIS_PREBUILT_DIR;

    const { error } = await runRollJson(config, { npm: true, publishOnly: true, tags: false });

    expect(error).toBeInstanceOf(Exit);
    expect((error as Exit)._tag).toBe("PrebuiltDirectoryMissing");
    expect(await ReleaseLedger.loadActive(fixture.root)).toBeNull();
  });
});
