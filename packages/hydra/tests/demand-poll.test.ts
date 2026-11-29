import { afterEach, describe, expect, test } from "bun:test";
import { createGitHubClient, jobMatches } from "../src/github";
import {
  createPollDemand,
  createQueuedJobBoard,
  type DemandSource,
  missingSlots,
  type SlotRecord,
} from "../src/supervisor";
import { type FakeGitHub, fakeGitHub } from "./helpers/fake-github";

const LABELS = ["self-hosted", "macOS", "ARM64", "acme-release"];
const POOL = "release";
const GROUP_ID = 3;
const WAIT_MS = 3_000;
const STEP_MS = 5;
const RUNNER_ID = 41;
const JIT = Buffer.from(`{"runner":"release-0a0b0c","secret":"${"s".repeat(64)}"}`).toString("base64");

type Runner = { busy: boolean; id: number; labels: { name: string }[]; name: string; status: string };

const fakes: FakeGitHub[] = [];
const sources: DemandSource[] = [];
let runsFail = false;

afterEach(async () => {
  runsFail = false;
  await Promise.all(sources.splice(0).map((source) => source.stop()));
  await Promise.all(fakes.splice(0).map((fake) => fake.stop()));
});

function api(
  runners: Map<string, Runner>,
  groups = [{ default: false, id: GROUP_ID, name: "release", visibility: "selected" }],
) {
  let nextId = RUNNER_ID;
  const fake = fakeGitHub(async (request, url) => {
    const path = url.pathname;
    if (path === "/orgs/acme/actions/runner-groups") return Response.json({ runner_groups: groups });
    if (path === "/repos/acme/app/actions/runs") {
      if (runsFail) return Response.json({ message: "Not Found" }, { status: 404 });
      const ids = url.searchParams.get("status") === "queued" ? [1] : [1, 2];
      return Response.json({ workflow_runs: ids.map((id) => ({ id })) });
    }
    if (path === "/repos/acme/app/actions/runs/1/jobs") {
      return Response.json({
        jobs: [
          { labels: LABELS, status: "queued" },
          { labels: ["ubuntu-latest"], status: "queued" },
        ],
      });
    }
    if (path === "/repos/acme/app/actions/runs/2/jobs") {
      return Response.json({
        jobs: [
          { labels: ["self-hosted", "ACME-release"], status: "queued" },
          { labels: LABELS, status: "in_progress" },
          { labels: [...LABELS, "gpu"], status: "queued" },
        ],
      });
    }
    if (path === "/orgs/acme/actions/runners/generate-jitconfig" && request.method === "POST") {
      const body = (await request.json()) as { labels: string[]; name: string };
      if (runners.has(body.name)) return Response.json({ message: "Conflict" }, { status: 409 });
      const runner = {
        busy: false,
        id: nextId++,
        labels: body.labels.map((name) => ({ name })),
        name: body.name,
        status: "offline",
      };
      runners.set(body.name, runner);
      return Response.json({ encoded_jit_config: JIT, runner }, { status: 201 });
    }
    if (path === "/orgs/acme/actions/runners" && request.method === "GET") {
      const runner = runners.get(url.searchParams.get("name") ?? "");
      return Response.json({ runners: runner ? [runner] : [], total_count: runner ? 1 : 0 });
    }
    const removal = path.match(/^\/orgs\/acme\/actions\/runners\/(\d+)$/);
    if (removal && request.method === "DELETE") {
      const runner = [...runners.values()].find((entry) => entry.id === Number(removal[1]));
      if (!runner) return Response.json({ message: "Not Found" }, { status: 404 });
      if (runner.busy) return Response.json({ message: "busy" }, { status: 422 });
      runners.delete(runner.name);
      return new Response(null, { status: 204 });
    }
    return undefined;
  });
  fakes.push(fake);
  return fake;
}

function slot(name: string, phase: SlotRecord["phase"]): SlotRecord {
  const at = new Date().toISOString();
  return { driver: "tart", name, phase, pool: POOL, requestedAt: at, since: at };
}

function poll(fake: FakeGitHub, slots: () => readonly SlotRecord[], runnerGroup = "release"): DemandSource {
  const github = createGitHubClient({ apiUrl: fake.url, auth: { token: async () => "ghs_test" } });
  const demand = createPollDemand({
    capacity: () => 2,
    github,
    intervalMs: 10,
    labels: LABELS,
    pool: POOL,
    reader: createQueuedJobBoard({
      client: github,
      freshMs: 0,
      pools: [
        {
          labels: LABELS,
          pool: POOL,
          priority: 50,
          repositories: async () => [{ owner: "acme", repo: "app" }],
          room: () => 2,
        },
      ],
    }).reader(POOL),
    runnerGroup,
    slots,
    url: "https://github.com/acme",
  });
  sources.push(demand);
  return demand;
}

async function until(condition: () => boolean, what: string): Promise<void> {
  const deadline = Date.now() + WAIT_MS;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
    await Bun.sleep(STEP_MS);
  }
}

describe("polled demand", () => {
  test("sees queued jobs while both slots are busy and wants a new slot only as one finishes", async () => {
    const fake = api(new Map());
    let slots = [slot("release-000001", "busy"), slot("release-000002", "busy")];
    const demand = poll(fake, () => slots);
    await demand.start();

    await until(() => demand.status().state === "polling", "the first poll");
    expect(demand.status()).toMatchObject({ demand: 2, kind: "poll", pool: POOL });
    expect(missingSlots(demand, slots)).toBe(0);

    slots = [slot("release-000001", "finishing"), slot("release-000002", "busy")];
    expect(demand.desired()).toBe(2);
    expect(missingSlots(demand, slots)).toBe(1);
  });

  test("wants no new slot while the queued jobs cannot be read", async () => {
    const fake = api(new Map());
    const slots = [slot("release-000001", "busy")];
    const demand = poll(fake, () => slots);
    await demand.start();
    await until(() => demand.status().state === "polling", "the first poll");
    expect(demand.desired()).toBe(2);

    runsFail = true;
    await until(() => demand.status().state === "retrying", "the failed poll");

    expect(demand.desired()).toBe(1);
    expect(missingSlots(demand, slots)).toBe(0);
  });

  test("counts a job only when the pool offers every label it asks for", () => {
    expect(jobMatches(["self-hosted", "ACME-release"], LABELS)).toBe(true);
    expect(jobMatches([...LABELS, "gpu"], LABELS)).toBe(false);
    expect(jobMatches([], LABELS)).toBe(false);
  });

  test("mints in the pool's runner group with its labels and recovers a name left by a crash", async () => {
    const runners = new Map<string, Runner>();
    const fake = api(runners);
    const demand = poll(fake, () => []);
    await demand.start();

    const first = await demand.mint("release-0a0b0c");
    const second = await demand.mint("release-0a0b0c");

    expect(second.runner.id).not.toBe(first.runner.id);
    expect([...runners.values()].map((runner) => runner.id)).toEqual([second.runner.id]);
    const mints = fake.requests.filter((request) => request.path.endsWith("/generate-jitconfig"));
    expect(JSON.parse(mints[0]?.body ?? "{}")).toEqual({
      labels: LABELS,
      name: "release-0a0b0c",
      runner_group_id: GROUP_ID,
      work_folder: "_work",
    });
    expect(second.jit.line()).toBe(`${JIT}\n`);
    expect(JSON.stringify(second)).not.toContain(JIT);
    expect(await demand.release(second.runner)).toBe("removed");
    expect(await demand.release(second.runner)).toBe("gone");
  });

  test("never removes a busy runner or one without the pool's labels to free a name", async () => {
    const runners = new Map<string, Runner>([
      [
        "release-111111",
        { busy: true, id: 7, labels: LABELS.map((name) => ({ name })), name: "release-111111", status: "online" },
      ],
      [
        "release-222222",
        { busy: false, id: 8, labels: [{ name: "other" }], name: "release-222222", status: "offline" },
      ],
    ]);
    const demand = poll(api(runners), () => []);
    await demand.start();

    await expect(demand.mint("release-111111")).rejects.toMatchObject({ problem: "runner-exists" });
    await expect(demand.mint("release-222222")).rejects.toMatchObject({ problem: "runner-exists" });
    expect([...runners.keys()]).toEqual(["release-111111", "release-222222"]);
  });

  test("refuses to start when the organisation has no runner group of the pool's name", async () => {
    const demand = poll(api(new Map()), () => [], "missing");
    await expect(demand.start()).rejects.toMatchObject({ _tag: "DemandError", problem: "runner-group-missing" });
    await expect(demand.mint("release-0a0b0c")).rejects.toMatchObject({ problem: "not-started" });
  });
});
