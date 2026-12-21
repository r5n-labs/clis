import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Exit } from "@r5n/cli-core";
import type { Alert } from "../src/alerts";
import { loadConfig } from "../src/config/load";
import { createGitHubClient } from "../src/github";
import type { RunnerInfo, StartOptions } from "../src/providers";
import type { RunnerProvider } from "../src/providers/types";
import { checkOffline } from "../src/supervisor/github-checks";
import type { RestartSettings, Track } from "../src/supervisor/policy";
import { superviseRunners } from "../src/supervisor/tick";
import type { DesiredState, HydraConfig, Profile, RunnerEntry } from "../src/types";
import { type FakeGitHub, fakeGitHub } from "./helpers/fake-github";

const SECOND = 1_000;
const START = 1_000_000;
const SETTINGS: RestartSettings = {
  backoffMs: [5 * SECOND, 10 * SECOND],
  cooldownMs: 60 * SECOND,
  healthyMs: 100 * SECOND,
  maxRestarts: 3,
  windowMs: 300 * SECOND,
};
const roots: string[] = [];
const fakes: FakeGitHub[] = [];

type Calls = { busy: string[]; start: string[]; stop: string[] };

type World = {
  alerts: Alert[];
  calls: Calls;
  clock: { at: number };
  emitted: string[];
  running: Set<string>;
  tracks: Map<string, Track>;
};

function profile(root: string): Profile {
  return {
    directory: join(root, "runners"),
    name: "runner",
    numberOfMachines: 3,
    os: "osx",
    provider: "github",
    url: "https://github.com/example/repo",
  };
}

function entry(root: string, id: string, desired?: DesiredState): RunnerEntry {
  return {
    createdAt: "2026-01-01T00:00:00Z",
    ...(desired ? { desired } : {}),
    directory: join(root, "runners", id),
    id,
    name: id,
    profile: "default",
    provider: "github",
    url: "https://github.com/example/repo",
  };
}

function recordDesired(root: string, desired: DesiredState): void {
  const path = join(root, "home/config.json");
  const config = JSON.parse(readFileSync(path, "utf8")) as HydraConfig;
  writeFileSync(path, JSON.stringify({ ...config, runners: config.runners?.map((entry) => ({ ...entry, desired })) }));
}

function world(
  runners: [string, DesiredState | undefined][],
  options: { alreadyRunning?: boolean; failStart?: Error } = {},
) {
  const root = mkdtempSync(join(tmpdir(), "hydra-supervisor-"));
  roots.push(root);
  const config: HydraConfig = {
    defaultProfile: "default",
    profiles: { default: profile(root) },
    runners: runners.map(([id, desired]) => entry(root, id, desired)),
  };
  mkdirSync(join(root, "home"));
  writeFileSync(join(root, "home/config.json"), JSON.stringify(config));
  for (const [id] of runners) mkdirSync(join(root, "runners", id), { recursive: true });

  const state: World = {
    alerts: [],
    calls: { busy: [], start: [], stop: [] },
    clock: { at: START },
    emitted: [],
    running: new Set(),
    tracks: new Map(),
  };
  const provider = {
    busy: async (id: string) => {
      state.calls.busy.push(id);
      return false;
    },
    list: async (): Promise<RunnerInfo[]> =>
      runners.map(([id]) => ({
        directory: join(root, "runners", id),
        id,
        name: id,
        status: state.running.has(id) ? "running" : "stopped",
      })),
    start: async (ids: string[], { wanted = () => true }: StartOptions = {}) => {
      state.calls.start.push(...ids);
      if (options.failStart) throw options.failStart;
      return ids.map((id) => {
        if (!wanted(id)) return "unwanted" as const;
        state.running.add(id);
        return options.alreadyRunning ? ("running" as const) : ("started" as const);
      });
    },
    stop: async (ids: string[]) => {
      state.calls.stop.push(...ids);
      for (const id of ids) state.running.delete(id);
      return ids.map(() => "stopped" as const);
    },
  } as unknown as RunnerProvider;

  const deps = () => ({
    config: loadConfig(join(root, "home")),
    emit: (line: string) => state.emitted.push(line),
    now: () => state.clock.at,
    providerFor: () => provider,
    raise: (alert: Alert) => state.alerts.push(alert),
    settings: SETTINGS,
    tracks: state.tracks,
  });
  return { deps, root, state };
}

afterEach(async () => {
  await Promise.all(fakes.splice(0).map((fake) => fake.stop()));
  for (const root of roots.splice(0)) rmSync(root, { force: true, recursive: true });
});

describe("superviseRunners", () => {
  test("starts the runners that should be running and are not, and leaves the others alone", async () => {
    const w = world([
      ["runner-1", "running"],
      ["runner-2", "stopped"],
      ["runner-3", undefined],
    ]);

    const report = await superviseRunners(w.deps());

    expect(w.state.calls.start).toEqual(["runner-1"]);
    expect(report.restarted).toEqual(["default/runner-1"]);
    expect(w.state.alerts).toMatchObject([{ profile: "default", reason: "runner-down", runner: "runner-1" }]);
  });

  test("does nothing for a runner that is running", async () => {
    const w = world([["runner-1", "running"]]);
    w.state.running.add("runner-1");

    const report = await superviseRunners(w.deps());

    expect(w.state.calls.start).toEqual([]);
    expect([...report.alive]).toEqual(["default/runner-1"]);
    expect(w.state.alerts).toEqual([]);
  });

  test("waits out the backoff before it starts a runner that went down again", async () => {
    const w = world([["runner-1", "running"]]);

    await superviseRunners(w.deps());
    w.state.running.clear();
    w.state.clock.at += 4 * SECOND;
    await superviseRunners(w.deps());
    w.state.clock.at += SECOND;
    await superviseRunners(w.deps());

    expect(w.state.calls.start).toEqual(["runner-1", "runner-1"]);
  });

  test("stops restarting a runner that keeps exiting, says so once and tries again after the cooldown", async () => {
    const w = world([["runner-1", "running"]]);
    const pass = async (after: number) => {
      w.state.running.clear();
      w.state.clock.at += after;
      return superviseRunners(w.deps());
    };

    await pass(0);
    await pass(5 * SECOND);
    await pass(10 * SECOND);
    const looping = await pass(10 * SECOND);
    const cooling = await pass(SECOND);
    const retry = await pass(SETTINGS.cooldownMs);

    expect(looping.crashLoops).toEqual(["default/runner-1"]);
    expect(cooling.crashLoops).toEqual([]);
    expect(w.state.alerts.filter((alert) => alert.reason === "runner-crash-loop")).toHaveLength(1);
    expect(w.state.calls.start).toHaveLength(4);
    expect(retry.restarted).toEqual(["default/runner-1"]);
  });

  test("reports a runner it cannot start and keeps going with the others", async () => {
    const w = world([["runner-1", "running"]], {
      failStart: new Exit("Cannot start runner runner-1: its directory is missing"),
    });

    const report = await superviseRunners(w.deps());

    expect(report.failed).toEqual(["default/runner-1"]);
    expect(w.state.emitted.join("\n")).toContain("could not be started: Cannot start runner runner-1");
    expect(w.state.alerts).toMatchObject([
      { detail: expect.stringContaining("its directory is missing"), reason: "runner-down" },
    ]);
  });

  test("leaves a runner stopped that hydra stop recorded after the pass read the config", async () => {
    const w = world([["runner-1", "running"]]);
    const deps = w.deps();
    expect(deps.config.get("runners")?.[0]?.desired).toBe("running");
    recordDesired(w.root, "stopped");

    const report = await superviseRunners(deps);

    expect(w.state.running.size).toBe(0);
    expect(report.restarted).toEqual([]);
    expect(report.alive.size).toBe(0);
    expect(w.state.alerts).toEqual([]);
    expect(w.state.emitted).toEqual(["default/runner-1 was stopped meanwhile; left it stopped"]);
  });

  test("counts a runner that start found running, or adopted, as alive and raises no alert", async () => {
    const w = world([["runner-1", "running"]], { alreadyRunning: true });

    const report = await superviseRunners(w.deps());

    expect(report.restarted).toEqual([]);
    expect([...report.alive]).toEqual(["default/runner-1"]);
    expect(w.state.alerts).toEqual([]);
    expect(w.state.emitted).toEqual(["default/runner-1 was running already; recorded its process"]);
  });

  test("forgets the history of a runner that is no longer wanted", async () => {
    const w = world([["runner-1", "running"]]);
    await superviseRunners(w.deps());
    expect([...w.state.tracks.keys()]).toEqual(["default/runner-1"]);

    writeFileSync(
      join(w.root, "home/config.json"),
      JSON.stringify({ defaultProfile: "default", profiles: { default: profile(w.root) }, runners: [] }),
    );
    await superviseRunners(w.deps());

    expect(w.state.tracks.size).toBe(0);
  });
});

describe("checkOffline", () => {
  const OFFLINE_AFTER = 10 * 60 * SECOND;

  function github(status: "offline" | "online" | undefined) {
    const api = fakeGitHub((_request, url) =>
      url.pathname === "/repos/example/repo/actions/runners"
        ? Response.json({
            runners: status ? [{ busy: false, id: 1, name: "runner-1", status }] : [],
            total_count: status ? 1 : 0,
          })
        : undefined,
    );
    fakes.push(api);
    return {
      client: createGitHubClient({ apiUrl: api.url, auth: { token: async () => "token" } }),
      credentials: { kind: "gh" as const, token: async () => "token" },
    };
  }

  async function check(
    w: ReturnType<typeof world>,
    status: "offline" | "online" | undefined,
    offlineSince: Map<string, number>,
  ) {
    const deps = w.deps();
    return checkOffline({
      alive: new Set(["default/runner-1"]),
      config: deps.config,
      connection: github(status),
      emit: deps.emit,
      now: deps.now,
      offlineAfterMs: OFFLINE_AFTER,
      offlineSince,
      providerFor: deps.providerFor,
      raise: deps.raise,
    });
  }

  test("leaves a runner that GitHub shows online alone", async () => {
    const w = world([["runner-1", "running"]]);
    const since = new Map([["default/runner-1", START - OFFLINE_AFTER]]);

    const report = await check(w, "online", since);

    expect(report.offline).toEqual([]);
    expect(since.size).toBe(0);
  });

  test("waits until the runner has shown offline for the allowed time", async () => {
    const w = world([["runner-1", "running"]]);
    const since = new Map<string, number>();

    const first = await check(w, "offline", since);

    expect(first.offline).toEqual([]);
    expect(since.get("default/runner-1")).toBe(START);
    expect(w.state.calls.stop).toEqual([]);
  });

  test("raises an alert and restarts a runner that runs but stays offline", async () => {
    const w = world([["runner-1", "running"]]);
    const since = new Map([["default/runner-1", START - OFFLINE_AFTER]]);

    const report = await check(w, "offline", since);

    expect(report).toEqual({ offline: ["default/runner-1"], restarted: ["default/runner-1"] });
    expect(w.state.calls).toMatchObject({ start: ["runner-1"], stop: ["runner-1"] });
    expect(w.state.alerts).toMatchObject([{ reason: "runner-offline", runner: "runner-1" }]);
    expect(since.size).toBe(0);
  });

  test("does not start a runner again that hydra stop recorded after the pass read the config", async () => {
    const w = world([["runner-1", "running"]]);
    w.state.running.add("runner-1");
    const deps = w.deps();
    expect(deps.config.get("runners")?.[0]?.desired).toBe("running");
    recordDesired(w.root, "stopped");

    const report = await checkOffline({
      alive: new Set(["default/runner-1"]),
      config: deps.config,
      connection: github("offline"),
      emit: deps.emit,
      now: deps.now,
      offlineAfterMs: OFFLINE_AFTER,
      offlineSince: new Map([["default/runner-1", START - OFFLINE_AFTER]]),
      providerFor: deps.providerFor,
      raise: deps.raise,
    });

    expect(report.restarted).toEqual([]);
    expect(w.state.calls).toMatchObject({ start: ["runner-1"], stop: ["runner-1"] });
    expect(w.state.running.size).toBe(0);
    expect(w.state.emitted.join("\n")).toContain("it was stopped meanwhile, so it is left stopped");
  });

  test("treats a registration GitHub does not list like an offline one", async () => {
    const w = world([["runner-1", "running"]]);
    const since = new Map([["default/runner-1", START - OFFLINE_AFTER]]);

    await check(w, undefined, since);

    expect(w.state.alerts[0]?.detail).toContain("GitHub does not list it");
  });
});
