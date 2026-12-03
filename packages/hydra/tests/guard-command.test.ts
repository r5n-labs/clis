import { afterEach, expect, test } from "bun:test";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDirectoryFactory } from "@r5n/cli-core/testing";
import type { GuardCheck } from "../src/commands/guard/check";
import { openLedger } from "../src/supervisor";
import { hydraEnv, runHydra } from "./helpers/cli";
import { closedForks, type FakePolicyGitHub, fakeGroup, fakePolicyGitHub } from "./helpers/fake-policy";

const EXECUTABLE_MODE = 0o755;
const PRIVATE_DIR_MODE = 0o700;
const TOKEN = `ghs_${"c".repeat(36)}`;
const SUCCESS = 0;
const FAILURE = 1;
const MINTED = "hydra-acme-linux-0aaaaa";
const RESOURCES = { cpus: 2, diskGiB: 30, memoryMiB: 4096 };
const LINUX = {
  ceiling: "none",
  demand: "scaleset",
  driver: "apple-container",
  guestOs: "linux",
  labels: ["self-hosted", "Linux", "ARM64", "acme-linux"],
  resources: RESOURCES,
  runnerGroup: "ci",
  url: "https://github.com/acme",
};
const RELEASE = {
  ceiling: 2,
  demand: "poll",
  driver: "apple-container",
  guestOs: "linux",
  labels: ["self-hosted", "Linux", "ARM64", "acme-release"],
  resources: RESOURCES,
  secretBearing: true,
  url: "https://github.com/acme/app",
};

const fakes: FakePolicyGitHub[] = [];

afterEach(async () => {
  await Promise.all(fakes.splice(0).map((fake) => fake.stop()));
});
const tempRoot = tempDirectoryFactory("hydra-guard-command-");

function fixture(pools: Record<string, unknown> = { linux: LINUX, release: RELEASE }) {
  const root = tempRoot();
  const bin = join(root, "bin");
  const home = join(root, "home");
  mkdirSync(bin);
  mkdirSync(home, { mode: PRIVATE_DIR_MODE });
  writeFileSync(join(bin, "gh"), `#!/bin/sh\necho ${TOKEN}\n`, { mode: EXECUTABLE_MODE });
  writeFileSync(
    join(home, "config.json"),
    JSON.stringify({ alerts: { command: { argv: ["/bin/echo"] } }, fleet: { id: "acme" }, pools, profiles: {} }),
  );
  const fake = fakePolicyGitHub({
    groups: [
      fakeGroup({
        id: 7,
        name: "ci",
        repositories: [{ full_name: "acme/app", id: 11 }],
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
  const ledger = openLedger(home);
  ledger.request({ driver: "apple-container", name: MINTED, pool: "linux" });
  return { bin, fake, home, root };
}

async function hydra(f: ReturnType<typeof fixture>, argv: readonly string[]) {
  return runHydra(argv, {
    cwd: f.root,
    env: hydraEnv(f.root, { HYDRA_GITHUB_API_URL: f.fake.url, PATH: `${f.bin}:/usr/bin:/bin` }),
  });
}

function recorded(f: ReturnType<typeof fixture>) {
  return JSON.parse(readFileSync(join(f.home, "ledger/guard.json"), "utf8"));
}

test("guard record accepts the runners present, and guard check finds each later change until recorded again, also in JSON", async () => {
  const f = fixture();

  const record = await hydra(f, ["guard", "record"]);
  expect(record.exitCode).toBe(SUCCESS);
  expect(record.output).toContain(
    "runner group ci of acme (id 7): selected repositories (1), public repositories refused, any workflow",
  );
  expect(record.output).toContain("repository acme/app: private");
  expect(record.output).toContain(
    "fork pull requests: workflows of private repositories do not run; approval for all outside contributors",
  );
  expect(record.output).toContain("accepted 1 runner(s) Hydra did not mint");
  expect(record.output).toContain("102 old-runner-1");
  expect(record.output).not.toContain(MINTED);
  expect(recorded(f).pools.linux.acceptedRunners).toEqual([{ id: 102, name: "old-runner-1" }]);
  expect(f.fake.requests.every((request) => request.method === "GET")).toBe(true);

  const clean = await hydra(f, ["guard", "check"]);
  expect(clean.output).toContain("✓ linux");
  expect(clean.output).toContain("✓ release");
  expect(clean.exitCode).toBe(SUCCESS);
  const cleanJson = await hydra(f, ["guard", "check", "--json"]);
  expect(cleanJson.exitCode).toBe(SUCCESS);
  const passed = JSON.parse(cleanJson.stdout) as GuardCheck;
  expect(Object.keys(passed).sort()).toEqual(["ok", "pools", "recordedAt"]);
  expect(passed.ok).toBe(true);
  expect(Date.parse(passed.recordedAt)).not.toBeNaN();
  expect(passed.pools.map(({ findings, ok, pool }) => ({ findings, ok, pool }))).toEqual([
    { findings: [], ok: true, pool: "linux" },
    { findings: [], ok: true, pool: "release" },
  ]);
  expect(Object.keys(passed.pools[0] ?? {}).sort()).toEqual(["findings", "forkPolicy", "ok", "pool", "scope", "url"]);
  expect(passed.pools[0]?.scope).toMatchObject({ group: { id: 7, name: "ci" }, kind: "org", org: "acme" });
  expect(passed.pools[1]).toMatchObject({
    forkPolicy: { privateRepositories: { runWorkflows: false } },
    scope: { kind: "repo", repository: "acme/app", visibility: "private" },
    url: "https://github.com/acme/app",
  });

  f.fake.state.groups[0]?.repositories.push({ full_name: "acme/new", id: 13 });
  f.fake.state.groups[0]?.runners.push({ id: 103, name: "stranger" });
  const changed = await hydra(f, ["guard", "check"]);
  expect(changed.exitCode).toBe(FAILURE);
  expect(changed.output).toContain("✗ linux");
  expect(changed.output).toContain("1 repository (id 13) may now use runner group ci of acme");
  expect(changed.output).toContain("runner 103 in runner group ci of acme was not minted by this fleet");
  expect(changed.output).toContain("stranger");
  expect(changed.output).toContain("1 pool(s) differ from the guard record");
  const changedJson = await hydra(f, ["guard", "check", "--json"]);
  expect(changedJson.exitCode).toBe(FAILURE);
  const differs = JSON.parse(changedJson.stdout) as GuardCheck;
  expect(differs.ok).toBe(false);
  expect(differs.pools.map(({ ok, pool }) => ({ ok, pool }))).toEqual([
    { ok: false, pool: "linux" },
    { ok: true, pool: "release" },
  ]);
  expect(differs.pools[0]?.findings).toEqual([
    { detail: "1 repository (id 13) may now use runner group ci of acme", kind: "changed", names: ["acme/new"] },
    {
      detail: "runner 103 in runner group ci of acme was not minted by this fleet",
      kind: "foreign-runner",
      names: ["stranger"],
    },
  ]);
  expect(changedJson.stderr).toContain("1 pool(s) differ from the guard record");

  const again = await hydra(f, ["guard", "record"]);
  expect(again.exitCode).toBe(SUCCESS);
  expect(again.output).toContain("accepted these changes since the last record");
  expect(again.output).toContain("acme/new");
  expect((await hydra(f, ["guard", "check"])).exitCode).toBe(SUCCESS);
});

test("guard check reads the slot ledger without cutting a line that serve is still writing", async () => {
  const f = fixture();
  expect((await hydra(f, ["guard", "record"])).exitCode).toBe(SUCCESS);
  const ledgerFile = join(f.home, "ledger/slots.jsonl");
  appendFileSync(ledgerFile, '{"slot":"hydra-acme-linux-0bbbbb"');
  const before = readFileSync(ledgerFile, "utf8");

  const check = await hydra(f, ["guard", "check"]);

  expect(check.exitCode).toBe(SUCCESS);
  expect(readFileSync(ledgerFile, "utf8")).toBe(before);
});

test("guard record refuses a secret-bearing pool whose runner group allows public repositories", async () => {
  const f = fixture({ linux: { ...LINUX, secretBearing: true } });
  const group = f.fake.state.groups[0];
  if (group) group.allows_public_repositories = true;

  const result = await hydra(f, ["guard", "record"]);

  expect(result.exitCode).toBe(FAILURE);
  expect(result.output).toContain(
    "pool linux: runner group ci of acme allows public repositories, and the pool is secret-bearing",
  );
  expect(existsSync(join(f.home, "ledger/guard.json"))).toBe(false);
});

test("guard record refuses a runner group that does not exist", async () => {
  const f = fixture({ linux: { ...LINUX, runnerGroup: "missing" } });

  const result = await hydra(f, ["guard", "record"]);

  expect(result.exitCode).toBe(FAILURE);
  expect(result.output).toContain("pool linux: runner group missing of acme does not exist");
  expect(existsSync(join(f.home, "ledger/guard.json"))).toBe(false);
});

test("guard check and serve refuse a home without a guard record", async () => {
  const f = fixture();

  const check = await hydra(f, ["guard", "check"]);
  const serve = await hydra(f, ["serve"]);

  expect(check.exitCode).toBe(FAILURE);
  expect(check.output).toContain("This home has no guard record");
  expect(serve.exitCode).toBe(FAILURE);
  expect(serve.output).toContain("Pools need a guard record");
  expect(f.fake.requests).toEqual([]);
});

test("a damaged guard record or slot ledger stops guard check and serve with how to repair it", async () => {
  const f = fixture();
  expect((await hydra(f, ["guard", "record"])).exitCode).toBe(SUCCESS);
  const recordFile = join(f.home, "ledger/guard.json");
  const ledgerFile = join(f.home, "ledger/slots.jsonl");
  const valid = readFileSync(recordFile, "utf8");

  writeFileSync(recordFile, "{ damaged");
  const record = await hydra(f, ["guard", "check"]);
  expect(record.exitCode).toBe(FAILURE);
  expect(record.output).toContain("is not a valid guard record");
  expect(record.output).toContain("Repair or remove it, then run hydra guard record");

  writeFileSync(recordFile, valid);
  appendFileSync(ledgerFile, "{ damaged\n");
  const check = await hydra(f, ["guard", "check"]);
  const serve = await hydra(f, ["serve"]);
  expect(check.exitCode).toBe(FAILURE);
  expect(check.output).toContain("Repair the ledger, or restore it from a backup");
  expect(serve.exitCode).toBe(FAILURE);
  expect(serve.output).toContain("Slot ledger");
  expect(serve.output).toContain("Repair the ledger, or restore it from a backup");
});

test("a GitHub refusal stops guard record with the access it needs", async () => {
  const f = fixture();
  f.fake.state.failures = Number.POSITIVE_INFINITY;

  const result = await hydra(f, ["guard", "record"]);

  expect(result.exitCode).toBe(FAILURE);
  expect(result.output).toContain("returned 403");
  expect(result.output).toContain("admin:org");
  expect(result.output).not.toContain(TOKEN);
});
