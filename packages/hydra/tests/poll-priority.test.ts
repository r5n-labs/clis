import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { demandSources, type PoolPlan } from "../src/commands/serve/pools";
import type { PoolConfig } from "../src/config/pools";
import type { SlotHandle, SlotSpec } from "../src/drivers/types";
import { createGitHubClient, type GitHubClient } from "../src/github";
import { connectHost } from "../src/host";
import {
  createHostLink,
  createPollDemand,
  createPoolRepositories,
  createQueuedJobBoard,
  type DemandSource,
  openLedger,
  type SlotLedger,
  type Supervisor,
  slotRequests,
  startSupervisor,
} from "../src/supervisor";
import { type FakeDriver, fakeDriver } from "./helpers/fake-driver";
import { type FakeGitHub, fakeGitHub } from "./helpers/fake-github";
import { budgetFor, type HostFixture, removeRoots, startFixture, tempRoot } from "./helpers/host";

const RELEASE = ["self-hosted", "macOS", "ARM64", "acme-release"];
const MACOS = ["self-hosted", "macOS", "ARM64", "acme-macos"];
const EITHER = ["self-hosted", "macOS"];
const WAIT_MS = 5_000;
const STEP_MS = 5;
const POLL_MS = 10;
const TIMING = { healthMs: 50, pollMs: 10, retryMs: 20, stopMs: 1_000, tickMs: 20, undestroyedRetryMs: 50 };
const VM: Omit<PoolConfig, "labels" | "priority" | "runnerGroup"> = {
  ceiling: 2,
  demand: "poll",
  driver: "tart",
  guestOs: "macos",
  resources: { cpus: 4, diskGiB: 60, memoryMiB: 8192 },
  secretBearing: true,
  url: "https://github.com/acme",
};
const POOLS: Record<string, PoolConfig> = {
  macos: { ...VM, labels: MACOS, priority: 90, runnerGroup: "Default" },
  release: { ...VM, labels: RELEASE, priority: 100, runnerGroup: "release" },
};
const GROUPS = [
  { allows_public_repositories: false, default: true, id: 1, name: "Default", visibility: "all" },
  { allows_public_repositories: false, default: false, id: 3, name: "release", visibility: "selected" },
];
const APP = { archived: false, name: "app", owner: { login: "acme" }, private: true };
const JIT = Buffer.from(`{"secret":"${"s".repeat(64)}"}`).toString("base64");

const roots: string[] = [];
const fixtures: HostFixture[] = [];
const fakes: FakeGitHub[] = [];
const supervisors: Supervisor[] = [];
const sources: DemandSource[] = [];

afterEach(async () => {
  await Promise.all(supervisors.splice(0).map((supervisor) => supervisor.stop()));
  await Promise.all(sources.splice(0).map((source) => source.stop()));
  await Promise.all(fixtures.splice(0).map((fixture) => fixture.daemon.stop()));
  await Promise.all(fakes.splice(0).map((fake) => fake.stop()));
  removeRoots(roots);
});

async function until(check: () => boolean, what: string): Promise<void> {
  const deadline = Date.now() + WAIT_MS;
  while (!check()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
    await Bun.sleep(STEP_MS);
  }
}

function api(queue: string[][]) {
  const mints: { name: string; runner_group_id: number }[] = [];
  const fake = fakeGitHub(async (request, url) => {
    const path = url.pathname;
    if (path === "/orgs/acme/actions/runner-groups") return Response.json({ runner_groups: GROUPS });
    if (path === "/orgs/acme/repos") return Response.json([APP]);
    if (path === "/orgs/acme/actions/runner-groups/3/repositories") return Response.json({ repositories: [APP] });
    if (path === "/repos/acme/app/actions/runs") {
      return Response.json({ workflow_runs: url.searchParams.get("status") === "queued" ? [{ id: 11 }] : [] });
    }
    if (path === "/repos/acme/app/actions/runs/11/jobs") {
      return Response.json({ jobs: queue.map((labels) => ({ labels, status: "queued" })) });
    }
    if (path === "/orgs/acme/actions/runners/generate-jitconfig" && request.method === "POST") {
      const body = (await request.json()) as { labels: string[]; name: string; runner_group_id: number };
      mints.push({ name: body.name, runner_group_id: body.runner_group_id });
      const runner = { busy: false, id: mints.length, labels: [], name: body.name, status: "offline" };
      return Response.json({ encoded_jit_config: JIT, runner }, { status: 201 });
    }
    if (/^\/orgs\/acme\/actions\/runners\/\d+$/.test(path) && request.method === "DELETE") {
      return new Response(null, { status: 204 });
    }
    return undefined;
  });
  fakes.push(fake);
  const github = createGitHubClient({ apiUrl: fake.url, auth: { token: async () => "ghs_test" } });
  return { github, mints };
}

function spec(pool: string, name: string): SlotSpec {
  return {
    ...VM.resources,
    docker: false,
    foreignArch: false,
    guestOs: "macos",
    image: "acme-golden",
    name,
    pool,
    secretBearing: true,
  };
}

function pollSources(github: GitHubClient, ledger: SlotLedger, tick: () => void): Record<string, DemandSource> {
  const board = createQueuedJobBoard({
    client: github,
    freshMs: 0,
    pools: Object.entries(POOLS).map(([pool, config]) => ({
      labels: config.labels,
      pool,
      priority: config.priority ?? 0,
      repositories: createPoolRepositories({ github, pool, runnerGroup: config.runnerGroup, url: config.url }),
      room: () => 2,
    })),
  });
  return Object.fromEntries(
    Object.entries(POOLS).map(([pool, config]) => [
      pool,
      createPollDemand({
        capacity: () => 2,
        github,
        intervalMs: POLL_MS,
        labels: config.labels,
        onDemand: async () => tick(),
        pool,
        reader: board.reader(pool),
        runnerGroup: config.runnerGroup,
        slots: () => ledger.slots(),
        url: config.url,
      }),
    ]),
  );
}

async function fleet(queue: string[][]) {
  const root = tempRoot(roots, "hydra-priority-");
  const host = await startFixture(budgetFor(root, { memoryMiB: 32_768 }));
  fixtures.push(host);
  const { github } = api(queue);
  const ledger = openLedger(join(root, "home"));
  const driver = fakeDriver({ id: "tart" });
  const holder: { supervisor?: Supervisor } = {};
  const link = createHostLink({
    connect: () => connectHost(host.daemon.socketPath("acme")),
    reported: (reply) => holder.supervisor?.reported(reply),
    slots: () => slotRequests(ledger, POOLS),
  });
  const supervisor = await startSupervisor({
    alert: () => undefined,
    drivers: { macos: driver, release: driver },
    fleet: "acme",
    host: link,
    ledger,
    log: () => undefined,
    pools: POOLS,
    sources: pollSources(github, ledger, () => holder.supervisor?.tick()),
    spec,
    timing: TIMING,
  });
  holder.supervisor = supervisor;
  supervisors.push(supervisor);
  return { driver, host, ledger };
}

function slotsOf(ledger: SlotLedger, pool: string) {
  return ledger.slots().filter((slot) => slot.pool === pool);
}

function gateDestroy(driver: FakeDriver): () => void {
  const gate = Promise.withResolvers<void>();
  const destroy = driver.destroy;
  driver.destroy = async (slot: SlotHandle) => {
    await gate.promise;
    await destroy(slot);
  };
  return () => gate.resolve();
}

describe("macOS VMs shared by priority", () => {
  test("a VM freed while both pools wait goes to the higher-priority pool, though the other asked first", async () => {
    const queue = [MACOS, MACOS];
    const { driver, host, ledger } = await fleet(queue);

    await until(
      () => slotsOf(ledger, "macos").filter((slot) => slot.phase === "online").length === 2,
      "both VMs to come online",
    );
    const [first, second] = slotsOf(ledger, "macos");
    if (!first || !second) throw new Error("The ledger holds no macOS slots");
    for (const slot of [first, second]) {
      const guest = driver.guests.get(slot.name);
      if (guest) guest.state = { busy: true, kind: "runner-alive" };
    }
    await until(() => slotsOf(ledger, "macos").every((slot) => slot.phase === "busy"), "both jobs to start");
    queue.splice(0);

    const open = gateDestroy(driver);
    driver.exit(first, 0);
    await until(() => ledger.get(first.name)?.phase === "destroying", "the first VM to be destroyed");
    queue.push(MACOS);
    await until(() => slotsOf(ledger, "macos").length === 3, "the macOS pool to ask for the VM");
    queue.push(RELEASE);
    await until(() => slotsOf(ledger, "release").length === 1, "the release pool to ask for a VM");
    const waitingMacos = slotsOf(ledger, "macos").find((slot) => slot.name !== first.name && slot.name !== second.name);
    const release = slotsOf(ledger, "release")[0];
    if (!waitingMacos || !release) throw new Error("The waiting slots are missing");
    expect(Date.parse(waitingMacos.requestedAt)).toBeLessThanOrEqual(Date.parse(release.requestedAt));
    expect(host.daemon.leases().map((lease) => lease.slot)).toEqual([first.name, second.name]);

    open();
    await until(() => driver.calls.includes(`create ${release.name}`), "the release VM to be created");

    expect(host.daemon.leases().map((lease) => lease.slot)).toEqual([second.name, release.name]);
    expect(ledger.get(waitingMacos.name)?.phase).toBe("requested");
    expect(driver.calls).not.toContain(`create ${waitingMacos.name}`);
  });

  test("serve polls organisation pools in the runner group each names", async () => {
    const queue: string[][] = [];
    const { github, mints } = api(queue);
    const root = tempRoot(roots, "hydra-priority-");
    const ledger = openLedger(join(root, "home"));
    const driver = fakeDriver({ id: "tart" });
    const plan: PoolPlan = {
      drivers: { macos: driver, release: driver },
      images: { macos: "acme-golden", release: "acme-golden" },
      networks: [],
      unavailable: {},
    };
    const wired = demandSources(POOLS, plan, { apiUrl: "", capacity: () => 0, github, ledger, records: {} });
    sources.push(...Object.values(wired));

    expect(plan.unavailable).toEqual({});
    expect(Object.values(wired).map((source) => source.kind)).toEqual(["poll", "poll"]);
    for (const source of Object.values(wired)) await source.start();
    await wired.macos?.mint("hydra-acme-macos-a1b2c3");
    await wired.release?.mint("hydra-acme-release-d4e5f6");

    expect(mints).toEqual([
      { name: "hydra-acme-macos-a1b2c3", runner_group_id: 1 },
      { name: "hydra-acme-release-d4e5f6", runner_group_id: 3 },
    ]);
  });

  test("a priority pool that takes no new jobs leaves the jobs it shares to the other pools", async () => {
    const { github } = api([EITHER, RELEASE]);
    const root = tempRoot(roots, "hydra-priority-");
    const ledger = openLedger(join(root, "home"));
    const driver = fakeDriver({ id: "tart" });
    const plan: PoolPlan = {
      drivers: { macos: driver, release: driver },
      images: { macos: "acme-golden", release: "acme-golden" },
      networks: [],
      unavailable: {},
    };
    const wired = demandSources(POOLS, plan, {
      apiUrl: "",
      capacity: () => 0,
      github,
      ledger,
      records: {},
      serving: (pool) => pool !== "release",
    });
    sources.push(...Object.values(wired));
    for (const source of Object.values(wired)) await source.start();
    await until(
      () => Object.values(wired).every((source) => source.status().state === "polling"),
      "both pools to poll",
    );

    expect(wired.macos?.status().demand).toBe(1);
    expect(wired.release?.status().demand).toBe(1);
  });
});
