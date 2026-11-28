import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { HydraConfig, Profile, RunnerEntry } from "../src/types";
import { type FakeGitHub, fakeGitHub } from "./helpers/fake-github";

type Runner = { busy: boolean; id: number; name: string; status: "offline" | "online" };

type FakeOptions = {
  current?: Partial<Record<number, Runner | null>>;
  deleteStatus?: number;
  listStatus?: number;
  runners?: Runner[];
};

const CLI_PATH = resolve(import.meta.dir, "../src/cli.ts");
const GH_TOKEN = "gh-login-token";
const EXECUTABLE_MODE = 0o755;
const NO_CONTENT = 204;
const NOT_FOUND = 404;
const FORBIDDEN = 403;
const UNPROCESSABLE = 422;
const PAGE_ONE_SIZE = 3;
const SUCCESS = 0;
const ORG_RUNNERS = "/orgs/acme/actions/runners";
const roots: string[] = [];
const fakes: FakeGitHub[] = [];

const FLEET: Runner[] = [
  { busy: false, id: 11, name: "runner-1", status: "online" },
  { busy: false, id: 13, name: "runner-3", status: "offline" },
  { busy: false, id: 14, name: "runner-4", status: "online" },
  { busy: true, id: 15, name: "runner-5", status: "offline" },
  { busy: false, id: 16, name: "runner-6", status: "offline" },
  { busy: false, id: 18, name: "runner-8", status: "offline" },
  { busy: false, id: 19, name: "runner-2", status: "offline" },
  { busy: false, id: 21, name: "build-1", status: "offline" },
];

function fakeApi({ current = {}, deleteStatus, listStatus, runners = FLEET }: FakeOptions) {
  const registered = new Map(runners.map((runner) => [runner.id, runner]));
  const api = fakeGitHub((request, url) => {
    if (request.headers.get("authorization") !== `Bearer ${GH_TOKEN}`) {
      return Response.json({ message: "Bad credentials" }, { status: 401 });
    }
    const scope = url.pathname.match(/^\/(?:orgs\/acme|repos\/example\/repo)\/actions\/runners/)?.[0];
    if (!scope) return undefined;
    if (url.pathname === scope && request.method === "GET") {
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

function fixture(options: FakeOptions & { otherHome?: string; url?: string } = {}) {
  const root = mkdtempSync(join(tmpdir(), "hydra-reconcile-"));
  roots.push(root);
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
    overwrite: false,
    provider: "github",
    run: false,
    url: options.url ?? "https://github.com/acme",
  };
  const runners: RunnerEntry[] = ["runner-1", "runner-2"].map((id) => ({
    createdAt: new Date().toISOString(),
    directory: join(profile.directory, id),
    id,
    name: id,
    profile: "default",
    provider: "github",
    url: profile.url,
  }));
  registration(join(profile.directory, "runner-1"), { agentId: 11, agentName: "runner-1" });
  registration(join(profile.directory, "runner-2"), { agentId: 12, agentName: "runner-2" });
  registration(join(profile.directory, "runner-8"), { agentName: "runner-8" });
  const config: HydraConfig = { defaultProfile: "default", profiles: { default: profile }, runners };
  writeFileSync(join(root, ".hydra/config.json"), JSON.stringify(config));

  return { api: fakeApi(options), bin, root, user };
}

async function run(f: ReturnType<typeof fixture>, args: readonly string[]) {
  const proc = Bun.spawn([process.execPath, CLI_PATH, ...args], {
    cwd: f.root,
    env: {
      ...process.env,
      HOME: f.user,
      HYDRA_GITHUB_API_URL: f.api.url,
      HYDRA_HOME: join(f.root, ".hydra"),
      PATH: `${f.bin}:${process.env.PATH}`,
    },
    stderr: "pipe",
    stdout: "pipe",
  });
  const [exitCode, stdout, stderr] = await Promise.all([
    proc.exited,
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  return { exitCode, output: stdout + stderr };
}

function deletions(api: FakeGitHub): string[] {
  return api.requests.filter((request) => request.method === "DELETE").map((request) => request.path);
}

afterEach(async () => {
  await Promise.all(fakes.splice(0).map((fake) => fake.stop()));
  for (const root of roots.splice(0)) rmSync(root, { force: true, recursive: true });
});

describe("runners compared with GitHub", () => {
  test("status --github places every runner here, on GitHub or in both, across pages", async () => {
    const f = fixture();

    const result = await run(f, ["status", "--github"]);

    expect(result.exitCode).toBe(SUCCESS);
    for (const line of [
      "acme on GitHub\n",
      "  build-1  not in this home · offline, idle · id 21 · left alone: name not managed here\n",
      "  runner-1  registered · online, idle · id 11\n",
      "  runner-2  registered · not on GitHub\n",
      "  runner-2  not in this home · offline, idle · id 19 · left alone: name used by a runner in this home\n",
      "  runner-3  not in this home · offline, idle · id 13 · stale\n",
      "  runner-4  not in this home · online, idle · id 14 · left alone: online\n",
      "  runner-5  not in this home · offline, busy · id 15 · left alone: busy\n",
      "  runner-6  not in this home · offline, idle · id 16 · left alone: recorded in another Hydra home\n",
      "  runner-8  registered · offline, idle · id 18\n",
      "  8 on GitHub, 3 in this home: 2 in both, 1 only here, 6 only on GitHub, 1 stale\n",
      "Run hydra reconcile --dry-run to review 1 stale registration(s).",
    ]) {
      expect(result.output).toContain(line);
    }
    expect(f.api.requests.map(({ method, path }) => `${method} ${path}`)).toEqual([
      `GET ${ORG_RUNNERS}?per_page=100`,
      `GET ${ORG_RUNNERS}?per_page=100&page=2`,
    ]);
  });

  test("lists a repository's runners from the repository endpoint", async () => {
    const f = fixture({ url: "https://github.com/example/repo" });

    const result = await run(f, ["status", "--github"]);

    expect(result.exitCode).toBe(SUCCESS);
    expect(result.output).toContain("example/repo on GitHub\n");
    expect(f.api.requests[0]?.path).toBe("/repos/example/repo/actions/runners?per_page=100");
  });

  test("reconcile --dry-run prints what it would delete and deletes nothing", async () => {
    const f = fixture();

    const result = await run(f, ["reconcile", "--dry-run"]);

    expect(result.exitCode).toBe(SUCCESS);
    expect(result.output).toContain("  would delete runner-3 · id 13 · offline, idle\n");
    expect(result.output).toContain("  keep runner-4 · id 14 · online\n");
    expect(result.output).toContain("  keep runner-6 · id 16 · recorded in another Hydra home\n");
    expect(result.output).toContain("  keep runner-2 · id 19 · name used by a runner in this home\n");
    expect(result.output).toContain("  runner-2 is in this home but not registered on GitHub\n");
    expect(result.output).toContain("Would delete 1 registration(s). Run hydra reconcile --yes to delete them.");
    expect(f.api.requests.every((request) => request.method === "GET" && request.path.includes("per_page"))).toBe(true);
  });

  test("reconcile --yes deletes only the stale registration, by id, after reading it again", async () => {
    const f = fixture();

    const result = await run(f, ["reconcile", "--yes"]);

    expect(result.exitCode).toBe(SUCCESS);
    expect(result.output).toContain("runner-3 · id 13 · deleted\n");
    expect(result.output).toContain("Deleted 1 of 1 registration(s).");
    expect(f.api.requests.slice(-2).map(({ method, path }) => `${method} ${path}`)).toEqual([
      `GET ${ORG_RUNNERS}/13`,
      `DELETE ${ORG_RUNNERS}/13`,
    ]);

    const again = await run(f, ["reconcile", "--yes"]);
    expect(again.exitCode).toBe(SUCCESS);
    expect(again.output).toContain("Nothing to delete.");
    expect(deletions(f.api)).toEqual([`${ORG_RUNNERS}/13`]);
  });

  test.each<FakeOptions & { expected: string; removed: string[] }>([
    {
      current: { 13: { busy: false, id: 13, name: "runner-3", status: "online" } },
      expected: "runner-3 · id 13 · kept: it is no longer offline and idle",
      removed: [],
    },
    { current: { 13: null }, expected: "runner-3 · id 13 · already gone", removed: [] },
    {
      deleteStatus: UNPROCESSABLE,
      expected: "runner-3 · id 13 · kept: GitHub reports it busy",
      removed: [`${ORG_RUNNERS}/13`],
    },
  ])("keeps a registration whose state changed before the delete: $expected", async (options) => {
    const f = fixture(options);

    const result = await run(f, ["reconcile", "--yes"]);

    expect(result.exitCode).toBe(SUCCESS);
    expect(result.output).toContain(options.expected);
    expect(result.output).toContain("Deleted 0 of 1 registration(s).");
    expect(deletions(f.api)).toEqual(options.removed);
  });

  test.each([
    { args: ["reconcile"], expected: ["Deleting registrations requires confirmation", "Pass --yes"] },
    { args: ["reconcile", "--dry-run", "--yes"], expected: ["Pass either --dry-run or --yes, not both"] },
    {
      args: ["reconcile", "--yes"],
      expected: [`List the runners of acme failed: GET ${ORG_RUNNERS}?per_page=100 returned 403`, "admin:org"],
      listStatus: FORBIDDEN,
    },
    {
      args: ["reconcile", "--yes"],
      expected: ["Cannot read the runner records of", "Not deleting: another Hydra home may record these runners"],
      otherHome: "{ not json",
    },
  ])("refuses to delete without positive evidence and consent: $args $expected.0", async ({ args, ...options }) => {
    const f = fixture(options);

    const result = await run(f, args);

    expect(result.exitCode).not.toBe(SUCCESS);
    for (const text of options.expected) expect(result.output).toContain(text);
    expect(f.api.requests.some((request) => request.method !== "GET")).toBe(false);
  });
});
