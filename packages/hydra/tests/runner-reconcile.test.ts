import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDirectoryFactory } from "@r5n/cli-core/testing";
import type { HydraConfig, Profile, RunnerEntry } from "../src/types";
import { CLI_PATH, EXECUTABLE_MODE, FAILURE, runHydra, SUCCESS, USAGE } from "./helpers/cli";
import { type FakeGitHub, fakeGitHub } from "./helpers/fake-github";

type Runner = { busy: boolean; id: number; name: string; status: "offline" | "online" };

type FakeOptions = {
  current?: Partial<Record<number, Runner | null>>;
  deleteStatus?: number;
  listStatus?: number;
  onList?: () => void;
  runners?: Runner[];
};

type FixtureOptions = FakeOptions & {
  otherHome?: string;
  returning?: boolean;
  staleRecord?: { agentId?: number } | null;
  url?: string;
};

const GH_TOKEN = "gh-login-token";
const NO_CONTENT = 204;
const NOT_FOUND = 404;
const FORBIDDEN = 403;
const UNPROCESSABLE = 422;
const PAGE_ONE_SIZE = 3;
const TERMINAL_COLUMNS = 200;
const ORG_RUNNERS = "/orgs/acme/actions/runners";
const UNRECORDED = "not recorded in this home";
const UNREADABLE_HOME = "{ not json";
const fakes: FakeGitHub[] = [];

const FLEET: Runner[] = [
  { busy: false, id: 11, name: "runner-1", status: "online" },
  { busy: false, id: 13, name: "runner-3", status: "offline" },
  { busy: false, id: 14, name: "runner-4", status: "online" },
  { busy: true, id: 15, name: "runner-5", status: "offline" },
  { busy: false, id: 16, name: "runner-6", status: "offline" },
  { busy: false, id: 17, name: "runner-7", status: "offline" },
  { busy: false, id: 18, name: "runner-8", status: "offline" },
  { busy: false, id: 19, name: "runner-2", status: "offline" },
  { busy: false, id: 21, name: "build-1", status: "offline" },
];

function fakeApi({ current = {}, deleteStatus, listStatus, onList, runners = FLEET }: FakeOptions) {
  const registered = new Map(runners.map((runner) => [runner.id, runner]));
  const api = fakeGitHub((request, url) => {
    if (request.headers.get("authorization") !== `Bearer ${GH_TOKEN}`) {
      return Response.json({ message: "Bad credentials" }, { status: 401 });
    }
    const scope = url.pathname.match(/^\/(?:orgs\/acme|repos\/example\/repo)\/actions\/runners/)?.[0];
    if (!scope) return undefined;
    if (url.pathname === scope && request.method === "GET") {
      onList?.();
      if (listStatus) return Response.json({ message: "Must have admin rights" }, { status: listStatus });
      const all = [...registered.values()];
      const second = url.searchParams.get("page") === "2";
      const page = second ? all.slice(PAGE_ONE_SIZE) : all.slice(0, PAGE_ONE_SIZE);
      const next = `<${url.origin}${scope}?per_page=100&page=2>; rel="next"`;
      return Response.json(
        { runners: page.map((runner) => ({ ...runner, labels: [], os: "macOS" })), total_count: all.length },
        { headers: second || all.length <= PAGE_ONE_SIZE ? {} : { link: next } },
      );
    }
    const id = Number(url.pathname.slice(scope.length + 1));
    const runner = id in current ? current[id] : registered.get(id);
    if (!runner) return Response.json({ message: "Not Found" }, { status: NOT_FOUND });
    if (request.method === "GET") return Response.json({ ...runner, labels: [], os: "macOS" });
    if (request.method !== "DELETE") return undefined;
    if (deleteStatus) return Response.json({ message: "Runner is still running a job" }, { status: deleteStatus });
    registered.delete(id);
    return new Response(null, { status: NO_CONTENT });
  });
  fakes.push(api);
  return api;
}

function registration(directory: string, runner: { agentId?: number; agentName: string }) {
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, ".runner"), JSON.stringify({ ...runner, gitHubUrl: "https://github.com/acme" }));
}

function fixture(options: FixtureOptions = {}) {
  const root = tempRoot();
  const bin = join(root, "bin");
  const user = join(root, "user");
  mkdirSync(bin);
  mkdirSync(join(root, ".hydra"));
  mkdirSync(join(user, ".hydra"), { recursive: true });
  writeFileSync(
    join(bin, "gh"),
    `#!/bin/sh\nif [ "$*" = "auth token --hostname github.com" ]; then echo ${GH_TOKEN}; else exit 1; fi\n`,
    { mode: EXECUTABLE_MODE },
  );
  const otherHome: HydraConfig = {
    profiles: {},
    runners: [{ directory: "/srv/other/runner-6", id: "runner-6", profile: "other" } as RunnerEntry],
  };
  writeFileSync(join(user, ".hydra/config.json"), options.otherHome ?? JSON.stringify(otherHome));

  const profile: Profile = {
    directory: join(root, "runners"),
    name: "runner",
    numberOfMachines: 2,
    os: "osx",
    provider: "github",
    url: options.url ?? "https://github.com/acme",
  };
  const staleRecord = options.staleRecord === undefined ? { agentId: 13 } : options.staleRecord;
  const recorded: { agentId?: number; id: string }[] = [
    { id: "runner-1" },
    { id: "runner-2" },
    ...(staleRecord ? [{ ...staleRecord, id: "runner-3" }] : []),
  ];
  const runners: RunnerEntry[] = recorded.map((record) => ({
    ...record,
    createdAt: new Date().toISOString(),
    directory: join(profile.directory, record.id),
    name: record.id,
    profile: "default",
    provider: "github",
    url: profile.url,
  }));
  registration(join(profile.directory, "runner-1"), { agentId: 11, agentName: "runner-1" });
  registration(join(profile.directory, "runner-2"), { agentId: 12, agentName: "runner-2" });
  mkdirSync(join(profile.directory, "runner-7"));
  registration(join(profile.directory, "runner-8"), { agentName: "runner-8" });
  const config: HydraConfig = { defaultProfile: "default", profiles: { default: profile }, runners };
  writeFileSync(join(root, ".hydra/config.json"), JSON.stringify(config));

  const onList = options.returning
    ? () => registration(join(profile.directory, "runner-3"), { agentId: 13, agentName: "runner-3" })
    : undefined;
  return { api: fakeApi({ ...options, onList }), bin, config, root, user };
}

function addSharedProfile(f: ReturnType<typeof fixture>, url: string) {
  const directory = join(f.root, "runners");
  for (const id of ["app-1", "app-9"]) {
    mkdirSync(join(directory, id));
    writeFileSync(join(directory, id, ".runner"), JSON.stringify({ agentName: id, gitHubUrl: url }));
  }
  const base = f.config.profiles.default as Profile;
  f.config.profiles.app = { ...base, name: "app", url };
  f.config.runners?.push({
    createdAt: new Date().toISOString(),
    directory: join(directory, "app-1"),
    id: "app-1",
    name: "app-1",
    profile: "app",
    provider: "github",
    url,
  });
  writeFileSync(join(f.root, ".hydra/config.json"), JSON.stringify(f.config));
}

async function localIdsByScope(f: ReturnType<typeof fixture>): Promise<Record<string, string[]>> {
  const result = await run(f, ["status", "--github", "--json"]);
  expect(result.exitCode).toBe(SUCCESS);
  const report = JSON.parse(result.stdout) as {
    github: { scopes: { rows: { local?: { id: string } }[]; scope: string }[] };
  };
  return Object.fromEntries(
    report.github.scopes.map(({ rows, scope }) => [
      scope,
      rows.flatMap((row) => (row.local ? [row.local.id] : [])).sort(),
    ]),
  );
}

async function runOnTerminal(f: ReturnType<typeof fixture>, args: readonly string[]) {
  const chunks: string[] = [];
  const decoder = new TextDecoder();
  const proc = Bun.spawn([process.execPath, CLI_PATH, ...args], {
    cwd: f.root,
    env: {
      ...process.env,
      HOME: f.user,
      HYDRA_GITHUB_API_URL: f.api.url,
      HYDRA_HOME: join(f.root, ".hydra"),
      PATH: `${f.bin}:${process.env.PATH}`,
    },
    terminal: {
      cols: TERMINAL_COLUMNS,
      data: (_terminal, data) => {
        chunks.push(decoder.decode(data));
      },
    },
  });
  const exitCode = await proc.exited;
  proc.terminal?.close();
  return { exitCode, output: chunks.join("") };
}

async function run(f: ReturnType<typeof fixture>, args: readonly string[]) {
  return runHydra(args, {
    cwd: f.root,
    env: {
      ...process.env,
      HOME: f.user,
      HYDRA_GITHUB_API_URL: f.api.url,
      HYDRA_HOME: join(f.root, ".hydra"),
      PATH: `${f.bin}:${process.env.PATH}`,
    },
  });
}

type CleanupReport = {
  dryRun: boolean;
  registrations: { deleted: unknown[]; scopes: { scope: string }[]; stale: number };
  targets: string[];
};

const OLD_LOG_SECONDS = 30 * 24 * 60 * 60;

function oldLog(f: ReturnType<typeof fixture>): string {
  const diag = join(f.root, "runners/runner-1/_diag");
  mkdirSync(diag, { recursive: true });
  writeFileSync(join(diag, "Runner_20260101-000000-utc.log"), "new");
  const old = join(diag, "Runner_20250101-000000-utc.log");
  writeFileSync(old, "old");
  const then = Date.now() / 1_000 - OLD_LOG_SECONDS;
  utimesSync(old, then, then);
  return old;
}

function deletions(api: FakeGitHub): string[] {
  return api.requests.filter((request) => request.method === "DELETE").map((request) => request.path);
}

afterEach(async () => {
  await Promise.all(fakes.splice(0).map((fake) => fake.stop()));
});
const tempRoot = tempDirectoryFactory("hydra-reconcile-");

describe("runners compared with GitHub", () => {
  test("status --github places every runner here, on GitHub or in both, across pages", async () => {
    const f = fixture();

    const result = await run(f, ["status", "--github"]);

    expect(result.exitCode).toBe(SUCCESS);
    for (const line of [
      "acme on GitHub\n",
      "  build-1  not in this home · offline, idle · id 21 · left alone: not recorded in this home, name not managed here\n",
      "  runner-1  registered · online, idle · id 11\n",
      "  runner-2  registered · not on GitHub\n",
      `  runner-2  not in this home · offline, idle · id 19 · left alone: ${UNRECORDED}, name used by a runner in this home\n`,
      "  runner-3  recorded, no runner here · offline, idle · id 13 · stale\n",
      "  runner-4  not in this home · online, idle · id 14 · left alone: not recorded in this home\n",
      "  runner-5  not in this home · offline, busy · id 15 · left alone: not recorded in this home\n",
      `  runner-6  not in this home · offline, idle · id 16 · left alone: ${UNRECORDED}, recorded in another Hydra home\n`,
      "  runner-7  unknown · offline, idle · id 17\n",
      "  runner-8  registered · offline, idle · id 18\n",
      "  9 on GitHub, 5 in this home: 3 in both, 1 recorded without a runner, 1 only here, 5 only on GitHub, 1 stale\n",
      "Run hydra cleanup --registrations --dry-run to review 1 stale registration(s).",
    ]) {
      expect(result.output).toContain(line);
    }
    expect(f.api.requests.map(({ method, path }) => `${method} ${path}`)).toEqual([
      `GET ${ORG_RUNNERS}?per_page=100`,
      `GET ${ORG_RUNNERS}?per_page=100&page=2`,
    ]);
  });

  test("profiles of different scopes that share a runners directory each show only their own runners", async () => {
    const f = fixture({ runners: [] });
    addSharedProfile(f, "https://github.com/example/repo");

    expect(await localIdsByScope(f)).toEqual({
      acme: ["runner-1", "runner-2", "runner-3", "runner-7", "runner-8"],
      "example/repo": ["app-1", "app-9", "runner-7"],
    });
  });

  test("profiles of one scope that share a runners directory list each runner once", async () => {
    const f = fixture({ runners: [] });
    addSharedProfile(f, "https://github.com/acme");

    expect(await localIdsByScope(f)).toEqual({
      acme: ["app-1", "app-9", "runner-1", "runner-2", "runner-3", "runner-7", "runner-8"],
    });
  });

  test("lists a repository's runners from the repository endpoint", async () => {
    const f = fixture({ url: "https://github.com/example/repo" });

    const result = await run(f, ["status", "--github"]);

    expect(result.exitCode).toBe(SUCCESS);
    expect(result.output).toContain("example/repo on GitHub\n");
    expect(f.api.requests[0]?.path).toBe("/repos/example/repo/actions/runners?per_page=100");
  });

  test("cleanup --registrations --dry-run prints what it would delete and deletes nothing", async () => {
    const f = fixture();

    const result = await run(f, ["cleanup", "--registrations", "--dry-run"]);

    expect(result.exitCode).toBe(SUCCESS);
    expect(result.output).toContain("  would delete runner-3 · id 13 · offline, idle\n");
    expect(result.output).toContain(`  keep runner-4 · id 14 · ${UNRECORDED}\n`);
    expect(result.output).toContain(`  keep runner-6 · id 16 · ${UNRECORDED}, recorded in another Hydra home\n`);
    expect(result.output).toContain(`  keep runner-2 · id 19 · ${UNRECORDED}, name used by a runner in this home\n`);
    expect(result.output).toContain("  runner-2 is in this home but not registered on GitHub\n");
    expect(result.output).toContain(
      "Would delete 1 registration(s). Run hydra cleanup --registrations --yes to delete them.",
    );
    expect(f.api.requests.every((request) => request.method === "GET" && request.path.includes("per_page"))).toBe(true);
  });

  test("cleanup --registrations --dry-run --yes runs as a dry run and deletes nothing", async () => {
    const f = fixture();

    const result = await run(f, ["cleanup", "--registrations", "--dry-run", "--yes"]);

    expect(result.exitCode).toBe(SUCCESS);
    expect(result.output).toContain("  would delete runner-3 · id 13 · offline, idle\n");
    expect(f.api.requests.some((request) => request.method !== "GET")).toBe(false);
  });

  test("cleanup --registrations --json on a terminal refuses without prompting and names --yes", async () => {
    const f = fixture();

    const result = await runOnTerminal(f, ["cleanup", "--registrations", "--json"]);

    expect(result.exitCode).toBe(USAGE);
    expect(result.output).toContain("Deleting registrations requires confirmation");
    expect(result.output).toContain("Pass --yes to go ahead");
    expect(f.api.requests.some((request) => request.method !== "GET")).toBe(false);
  });

  test("cleanup -r --yes deletes only a recorded registration without a runner, after reading it again", async () => {
    const f = fixture();

    const result = await run(f, ["cleanup", "-r", "--yes"]);

    expect(result.exitCode).toBe(SUCCESS);
    expect(result.output).toContain("runner-3 · id 13 · deleted\n");
    expect(result.output).toContain("Deleted 1 of 1 registration(s).");
    expect(f.api.requests.slice(-2).map(({ method, path }) => `${method} ${path}`)).toEqual([
      `GET ${ORG_RUNNERS}/13`,
      `DELETE ${ORG_RUNNERS}/13`,
    ]);

    const again = await run(f, ["cleanup", "--registrations", "--yes"]);
    expect(again.exitCode).toBe(SUCCESS);
    expect(again.output).toContain("Nothing to delete.");
    expect(deletions(f.api)).toEqual([`${ORG_RUNNERS}/13`]);
  });

  test.each<FixtureOptions & { change: string; expected: string; removed: string[] }>([
    {
      change: "came online",
      current: { 13: { busy: false, id: 13, name: "runner-3", status: "online" } },
      expected: "runner-3 · id 13 · kept: it is no longer offline and idle",
      removed: [],
    },
    {
      change: "started a job",
      current: { 13: { busy: true, id: 13, name: "runner-3", status: "offline" } },
      expected: "runner-3 · id 13 · kept: it is no longer offline and idle",
      removed: [],
    },
    {
      change: "was renamed",
      current: { 13: { busy: false, id: 13, name: "runner-30", status: "offline" } },
      expected: "runner-3 · id 13 · kept: GitHub lists it under another name now",
      removed: [],
    },
    { change: "is gone", current: { 13: null }, expected: "runner-3 · id 13 · already gone", removed: [] },
    {
      change: "is busy at the delete",
      deleteStatus: UNPROCESSABLE,
      expected: "runner-3 · id 13 · kept: GitHub reports it busy",
      removed: [`${ORG_RUNNERS}/13`],
    },
    {
      change: "has a runner in this home again",
      expected: "runner-3 · id 13 · kept: its directory in this home holds a runner again",
      removed: [],
      returning: true,
    },
  ])("keeps a registration that changed before the delete: $change", async (options) => {
    const f = fixture(options);

    const result = await run(f, ["cleanup", "--registrations", "--yes"]);

    expect(result.exitCode).toBe(SUCCESS);
    expect(result.output).toContain(options.expected);
    expect(result.output).toContain("Deleted 0 of 1 registration(s).");
    expect(deletions(f.api)).toEqual(options.removed);
  });

  test.each([
    {
      args: ["cleanup", "--registrations"],
      exitCode: USAGE,
      expected: ["Deleting registrations requires confirmation", "Pass --yes"],
    },
    {
      args: ["cleanup", "--registrations", "--yes"],
      exitCode: FAILURE,
      expected: [`List the runners of acme failed: GET ${ORG_RUNNERS}?per_page=100 returned 403`, "admin:org"],
      listStatus: FORBIDDEN,
    },
    ...[
      ["cleanup", "--registrations", "--yes"],
      ["cleanup", "--registrations", "--dry-run"],
    ].map((args) => ({
      args,
      exitCode: FAILURE,
      expected: ["Cannot read the runner records of", "Not deleting: another Hydra home may record these runners"],
      otherHome: UNREADABLE_HOME,
    })),
  ])(
    "refuses to delete without positive evidence and consent: $args $expected.0",
    async ({ args, exitCode, ...options }) => {
      const f = fixture(options);

      const result = await run(f, args);

      expect(result.exitCode).toBe(exitCode);
      for (const text of options.expected) expect(result.output).toContain(text);
      expect(f.api.requests.some((request) => request.method !== "GET")).toBe(false);
    },
  );

  test.each([
    { case: "no record", local: "", staleRecord: null },
    { case: "a record of another id", local: ", name used by a runner in this home", staleRecord: { agentId: 99 } },
  ])("leaves alone an offline registration that only matches by name: $case", async ({ local, staleRecord }) => {
    const f = fixture({ staleRecord });

    const status = await run(f, ["status", "--github"]);
    const result = await run(f, ["cleanup", "--registrations", "--yes"]);

    expect(status.output).toContain(
      `  runner-3  not in this home · offline, idle · id 13 · left alone: ${UNRECORDED}${local}\n`,
    );
    expect(result.exitCode).toBe(SUCCESS);
    expect(result.output).toContain("Nothing to delete.");
    expect(deletions(f.api)).toEqual([]);
  });

  test("deletes by name a recorded registration when the record holds no id", async () => {
    const f = fixture({ staleRecord: {} });

    const result = await run(f, ["cleanup", "--registrations", "--yes"]);

    expect(result.exitCode).toBe(SUCCESS);
    expect(result.output).toContain("runner-3 · id 13 · deleted\n");
    expect(deletions(f.api)).toEqual([`${ORG_RUNNERS}/13`]);
  });

  test("status --github marks nothing stale while another home cannot be read", async () => {
    const f = fixture({ otherHome: UNREADABLE_HOME });

    const result = await run(f, ["status", "--github"]);

    expect(result.exitCode).toBe(SUCCESS);
    expect(result.output).toContain(
      "  runner-3  recorded, no runner here · offline, idle · id 13 · left alone: another Hydra home cannot be read\n",
    );
    expect(result.output).toContain("Cannot read the runner records of");
    expect(result.output).not.toContain("hydra cleanup --registrations --dry-run");
  });
});

describe("hydra cleanup --registrations", () => {
  test("writes one JSON document with a registrations object and keeps its text plan off stderr", async () => {
    const f = fixture();

    const result = await run(f, ["cleanup", "--registrations", "--yes", "--json"]);

    expect(result.exitCode).toBe(SUCCESS);
    const report = JSON.parse(result.stdout) as CleanupReport;
    expect(report).toMatchObject({ dryRun: false, freedBytes: 0, report: {}, targets: [] });
    expect(report.registrations.stale).toBe(1);
    expect(report.registrations.deleted).toEqual([{ id: 13, name: "runner-3", outcome: "deleted" }]);
    expect(report.registrations.scopes.map(({ scope }) => scope)).toEqual(["acme"]);
    expect(result.stderr).not.toContain("would delete");
    expect(result.stderr).not.toContain("runner-3");
    expect(deletions(f.api)).toEqual([`${ORG_RUNNERS}/13`]);
  });

  test("--dry-run --json lists the stale registrations and deletes nothing", async () => {
    const f = fixture();

    const result = await run(f, ["cleanup", "--registrations", "--dry-run", "--json"]);

    expect(result.exitCode).toBe(SUCCESS);
    const report = JSON.parse(result.stdout) as CleanupReport;
    expect(report.dryRun).toBe(true);
    expect(report.registrations).toMatchObject({ deleted: [], stale: 1 });
    expect(result.stderr).toBe("");
    expect(deletions(f.api)).toEqual([]);
  });

  test("cleans local targets and registrations in one run", async () => {
    const f = fixture();
    const old = oldLog(f);

    const result = await run(f, ["cleanup", "--logs", "--registrations", "--yes", "--json"]);

    expect(result.exitCode).toBe(SUCCESS);
    const report = JSON.parse(result.stdout) as CleanupReport;
    expect(report.targets).toEqual(["logs"]);
    expect(report.registrations.stale).toBe(1);
    expect(existsSync(old)).toBe(false);
    expect(deletions(f.api)).toEqual([`${ORG_RUNNERS}/13`]);
  });

  test("stops before any local or remote deletion while another home cannot be read", async () => {
    const f = fixture({ otherHome: UNREADABLE_HOME });
    const old = oldLog(f);

    const result = await run(f, ["cleanup", "--logs", "--work", "--registrations", "--yes"]);

    expect(result.exitCode).toBe(FAILURE);
    expect(result.output).toContain("Not deleting: another Hydra home may record these runners");
    expect(existsSync(old)).toBe(true);
    expect(f.api.requests.some((request) => request.method !== "GET")).toBe(false);
  });

  test("plain cleanup never contacts GitHub, whatever cleanup.targets holds", async () => {
    const f = fixture();
    f.config.cleanup = { targets: ["logs", "work", "shared"] };
    writeFileSync(join(f.root, ".hydra/config.json"), JSON.stringify(f.config));

    const result = await run(f, ["cleanup", "--yes", "--json"]);

    expect(result.exitCode).toBe(SUCCESS);
    const report = JSON.parse(result.stdout) as CleanupReport;
    expect(report.targets).toEqual(["logs", "work", "shared"]);
    expect(report).not.toHaveProperty("registrations");
    expect(f.api.requests).toEqual([]);
  });
});
