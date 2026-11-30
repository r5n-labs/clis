import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PoolConfig } from "../src/config/pools";
import { createGitHubClient } from "../src/github";
import {
  baselineOf,
  createGuardReader,
  type GuardFinding,
  guardFindings,
  mintedRunners,
  type PoolSnapshot,
  readGuardRecord,
  writeGuardRecord,
} from "../src/guard";
import { closedForks, type FakePolicyGitHub, fakeGroup, fakePolicyGitHub } from "./helpers/fake-policy";

const TOKEN = `ghs_${"g".repeat(36)}`;
const MODE_BITS = 0o777;
const PRIVATE_MODE = 0o600;
const SHARED_DIR_MODE = 0o777;
const MINTED = "hydra-acme-linux-0aaaaa";
const LEDGER = mintedRunners([{ name: MINTED, runner: { id: 101, name: MINTED } }]);
const NO_LEDGER = mintedRunners([]);
const LINUX: PoolConfig = {
  ceiling: "none",
  demand: "scaleset",
  driver: "apple-container",
  guestOs: "linux",
  labels: ["self-hosted", "Linux", "ARM64", "acme-linux"],
  resources: { cpus: 2, diskGiB: 30, memoryMiB: 4096 },
  runnerGroup: "ci",
  url: "https://github.com/acme",
};
const RELEASE: PoolConfig = {
  ...LINUX,
  demand: "poll",
  runnerGroup: undefined,
  secretBearing: true,
  url: "https://github.com/acme/app",
};

const fakes: FakePolicyGitHub[] = [];
const roots: string[] = [];

afterEach(async () => {
  await Promise.all(fakes.splice(0).map((fake) => fake.stop()));
  for (const root of roots.splice(0)) rmSync(root, { force: true, recursive: true });
});

function world(): FakePolicyGitHub {
  const fake = fakePolicyGitHub({
    groups: [
      fakeGroup({ default: true, id: 1, name: "Default", visibility: "all" }),
      fakeGroup({
        id: 7,
        name: "ci",
        repositories: [
          { full_name: "acme/app", id: 11 },
          { full_name: "acme/site", id: 12 },
        ],
        runners: [
          { id: 101, name: MINTED },
          { id: 102, name: "old-runner-1" },
        ],
      }),
    ],
    repositories: {
      app: { approval: "all_external_contributors", privateFork: closedForks(), runners: [], visibility: "private" },
    },
  });
  fakes.push(fake);
  return fake;
}

async function snapshots(fake: FakePolicyGitHub, pools: Record<string, PoolConfig>) {
  const client = createGitHubClient({ apiUrl: fake.url, auth: { token: async () => TOKEN } });
  return createGuardReader(client).snapshots(pools);
}

async function snapshot(fake: FakePolicyGitHub, config: PoolConfig = LINUX): Promise<PoolSnapshot> {
  const read = await snapshots(fake, { pool: config });
  return read.pool as PoolSnapshot;
}

function details(findings: readonly GuardFinding[]): string[] {
  return findings.map((finding) => finding.detail);
}

describe("guard snapshots", () => {
  test("read each organisation's policy and each runner group once, however many pools share them", async () => {
    const fake = world();

    const read = await snapshots(fake, { linux: LINUX, "linux-docker": LINUX, release: RELEASE });

    expect(read.linux).toEqual(read["linux-docker"] as PoolSnapshot);
    expect(read.linux?.scope).toMatchObject({
      group: {
        allowsPublicRepositories: false,
        id: 7,
        repositories: [
          { id: 11, name: "acme/app" },
          { id: 12, name: "acme/site" },
        ],
        restrictedToWorkflows: false,
        visibility: "selected",
      },
      groupName: "ci",
      kind: "org",
      org: "acme",
    });
    expect(read.linux?.forkPolicy).toEqual({
      approval: "all_external_contributors",
      privateRepositories: { requireApproval: true, runWorkflows: false, sendSecrets: false, sendWriteTokens: false },
    });
    expect(read.release?.scope).toEqual({ kind: "repo", repository: "acme/app", visibility: "private" });
    expect(read.release?.forkPolicy).toEqual({
      privateRepositories: { requireApproval: true, runWorkflows: false, sendSecrets: false, sendWriteTokens: false },
    });
    const paths = fake.requests.map((request) => new URL(request.path, fake.url).pathname);
    expect(paths.filter((path) => path.endsWith("/fork-pr-contributor-approval"))).toHaveLength(1);
    expect(paths.filter((path) => path === "/orgs/acme/actions/runner-groups/7/runners")).toHaveLength(1);
    expect(fake.requests.every((request) => request.method === "GET")).toBe(true);
  });

  test("a public repository reads the contributor approval policy instead of the private one", async () => {
    const fake = world();
    const app = fake.state.repositories.app;
    if (app) app.visibility = "public";

    const read = await snapshot(fake, RELEASE);

    expect(read.scope).toEqual({ kind: "repo", repository: "acme/app", visibility: "public" });
    expect(read.forkPolicy).toEqual({ approval: "all_external_contributors" });
  });
});

describe("guard findings", () => {
  test("a pool as recorded has no findings, and the runners present when recorded are accepted", async () => {
    const fake = world();
    const minted = LEDGER;
    const baseline = baselineOf(await snapshot(fake), minted);

    expect(baseline.acceptedRunners).toEqual([{ id: 102, name: "old-runner-1" }]);
    expect(guardFindings({ baseline, config: LINUX, minted, snapshot: await snapshot(fake) })).toEqual([]);
  });

  test("each change to the runner group and the fork policy is a finding", async () => {
    const fake = world();
    const minted = LEDGER;
    const baseline = baselineOf(await snapshot(fake), minted);
    const group = fake.state.groups[1];
    if (!group) throw new Error("no group");
    group.visibility = "all";
    group.allows_public_repositories = true;
    group.restricted_to_workflows = true;
    group.selected_workflows = ["acme/app/.github/workflows/ci.yml@refs/heads/main"];
    group.repositories = [
      { full_name: "acme/app", id: 11 },
      { full_name: "acme/new", id: 13 },
    ];
    fake.state.privateFork = {
      ...closedForks(),
      run_workflows_from_fork_pull_requests: true,
      send_secrets_and_variables: true,
    };
    fake.state.approval = "first_time_contributors";

    const findings = guardFindings({ baseline, config: LINUX, minted, snapshot: await snapshot(fake) });

    expect(details(findings)).toEqual([
      "runner group ci of acme now admits all repositories, recorded selected repositories",
      "runner group ci of acme now allows public repositories",
      "runner group ci of acme is now restricted to selected workflows",
      "runner group ci of acme lists 1 workflow more",
      "acme now asks approval for fork pull request workflows of first-time contributors, recorded all outside contributors",
      "acme now runs workflows from fork pull requests of private repositories",
      "acme now sends secrets and variables to fork pull request workflows",
    ]);
    expect(findings.every((finding) => finding.kind === "changed")).toBe(true);
    expect(findings[3]?.names).toEqual(["acme/app/.github/workflows/ci.yml@refs/heads/main"]);
  });

  test("repositories that gain or lose access are findings named by id", async () => {
    const fake = world();
    const baseline = baselineOf(await snapshot(fake), NO_LEDGER);
    const group = fake.state.groups[1];
    if (!group) throw new Error("no group");
    group.repositories = [
      { full_name: "acme/app", id: 11 },
      { full_name: "acme/new", id: 13 },
    ];

    const findings = guardFindings({ baseline, config: LINUX, minted: NO_LEDGER, snapshot: await snapshot(fake) });

    expect(details(findings)).toEqual([
      "1 repository (id 13) may now use runner group ci of acme",
      "1 repository (id 12) may no longer use runner group ci of acme",
    ]);
    expect(findings.map((finding) => finding.names)).toEqual([["acme/new"], ["acme/site"]]);
  });

  test("a runner Hydra did not mint is a finding that keeps its name out of the detail", async () => {
    const fake = world();
    const minted = LEDGER;
    const baseline = baselineOf(await snapshot(fake), minted);
    const name = "`@everyone` http://example.com";
    fake.state.groups[1]?.runners.push({ id: 103, name }, { id: 104, name: "hydra-acme-linux-0bbbbb" });
    const later = mintedRunners([
      { name: MINTED, runner: { id: 101, name: MINTED } },
      { name: "hydra-acme-linux-0bbbbb" },
    ]);

    const findings = guardFindings({ baseline, config: LINUX, minted: later, snapshot: await snapshot(fake) });

    expect(findings).toEqual([
      {
        detail: "runner 103 in runner group ci of acme was not minted by this fleet",
        kind: "foreign-runner",
        names: [name],
      },
    ]);
  });

  test("a runner named like this fleet's but missing from its ledger is a finding", async () => {
    const fake = world();
    const baseline = baselineOf(await snapshot(fake), LEDGER);
    fake.state.groups[1]?.runners.push({ id: 105, name: "hydra-acme-linux-0ccccc" });

    const findings = guardFindings({ baseline, config: LINUX, minted: LEDGER, snapshot: await snapshot(fake) });

    expect(findings.map((finding) => finding.kind)).toEqual(["foreign-runner"]);
  });

  test("a runner that takes the name of a slot whose runner the ledger recorded under another id is a finding", async () => {
    const fake = world();
    const baseline = baselineOf(await snapshot(fake), LEDGER);
    const group = fake.state.groups[1];
    if (group) group.runners = [{ id: 106, name: MINTED }, ...group.runners.filter((runner) => runner.id !== 101)];

    const findings = guardFindings({ baseline, config: LINUX, minted: LEDGER, snapshot: await snapshot(fake) });

    expect(findings).toEqual([
      {
        detail: "runner 106 in runner group ci of acme was not minted by this fleet",
        kind: "foreign-runner",
        names: [MINTED],
      },
    ]);
  });

  test("a secret-bearing pool open to public repositories is a finding even when recorded so", async () => {
    const fake = world();
    const group = fake.state.groups[1];
    if (!group) throw new Error("no group");
    group.allows_public_repositories = true;
    const secret = { ...LINUX, secretBearing: true };
    const baseline = baselineOf(await snapshot(fake, secret), NO_LEDGER);

    const findings = guardFindings({
      baseline,
      config: secret,
      minted: NO_LEDGER,
      snapshot: await snapshot(fake, secret),
    });
    const plain = guardFindings({ baseline, config: LINUX, minted: NO_LEDGER, snapshot: await snapshot(fake) });

    expect(findings).toEqual([
      {
        detail: "runner group ci of acme allows public repositories, and the pool is secret-bearing",
        kind: "public-access",
      },
    ]);
    expect(plain).toEqual([]);
  });

  test("a secret-bearing repository pool whose repository turned public has two findings", async () => {
    const fake = world();
    const baseline = baselineOf(await snapshot(fake, RELEASE), NO_LEDGER);
    const app = fake.state.repositories.app;
    if (app) app.visibility = "public";

    const findings = guardFindings({
      baseline,
      config: RELEASE,
      minted: NO_LEDGER,
      snapshot: await snapshot(fake, RELEASE),
    });

    expect(details(findings)).toEqual([
      "repository acme/app is public, and the pool is secret-bearing",
      "repository acme/app is now public, recorded private",
    ]);
  });

  test("a pool the record does not hold, or holds for another URL or group, is unrecorded", async () => {
    const fake = world();
    const read = await snapshot(fake);
    const baseline = baselineOf(read, NO_LEDGER);
    const moved = { ...LINUX, runnerGroup: "Default" };

    expect(guardFindings({ baseline: undefined, config: LINUX, minted: NO_LEDGER, snapshot: read })).toEqual([
      { detail: "the guard record holds no baseline for this pool", kind: "unrecorded" },
    ]);
    expect(
      details(guardFindings({ baseline, config: moved, minted: NO_LEDGER, snapshot: await snapshot(fake, moved) })),
    ).toEqual(["the guard record holds the pool in runner group ci"]);
    expect(
      details(
        guardFindings({
          baseline: { ...baseline, url: "https://github.com/other" },
          config: LINUX,
          minted: NO_LEDGER,
          snapshot: read,
        }),
      ),
    ).toEqual(["the guard record holds the pool with https://github.com/other"]);
  });

  test("a deleted runner group is a finding", async () => {
    const fake = world();
    const baseline = baselineOf(await snapshot(fake), LEDGER);
    fake.state.groups.splice(1, 1);

    const findings = guardFindings({ baseline, config: LINUX, minted: LEDGER, snapshot: await snapshot(fake) });

    expect(details(findings)).toEqual(["runner group ci of acme no longer exists"]);
  });
});

describe("guard record file", () => {
  test("is written privately and read back as written", async () => {
    const fake = world();
    const home = mkdtempSync(join(tmpdir(), "hydra-guard-"));
    roots.push(home);
    const record = {
      pools: { linux: baselineOf(await snapshot(fake), NO_LEDGER) },
      recordedAt: "2026-01-01T00:00:00.000Z",
    };

    writeGuardRecord(home, record);

    expect(readGuardRecord(home)).toEqual(record);
    expect(statSync(join(home, "ledger/guard.json")).mode & MODE_BITS).toBe(PRIVATE_MODE);
  });

  test("is refused when other users can write its directory, and absent before the first record", async () => {
    const home = mkdtempSync(join(tmpdir(), "hydra-guard-"));
    roots.push(home);
    expect(readGuardRecord(home)).toBeUndefined();
    writeGuardRecord(home, { pools: {}, recordedAt: "2026-01-01T00:00:00.000Z" });

    chmodSync(join(home, "ledger"), SHARED_DIR_MODE);

    expect(() => readGuardRecord(home)).toThrow("can be written by other users");
    expect(() => writeGuardRecord(home, { pools: {}, recordedAt: "2026-01-02T00:00:00.000Z" })).toThrow(
      "can be written by other users",
    );
  });
});
