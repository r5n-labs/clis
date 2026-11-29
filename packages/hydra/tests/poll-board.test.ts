import { afterEach, describe, expect, test } from "bun:test";
import { createGitHubClient, type GitHubClient } from "../src/github";
import {
  claimQueuedJobs,
  createPoolRepositories,
  createQueuedJobBoard,
  type PolledPool,
  REPOSITORY_REFRESH_MS,
} from "../src/supervisor";
import { type FakeGitHub, fakeGitHub } from "./helpers/fake-github";

const RELEASE = ["self-hosted", "macOS", "ARM64", "acme-release"];
const MACOS = ["self-hosted", "macOS", "ARM64", "acme-macos"];
const EITHER = ["self-hosted", "macOS"];
const NOT_MODIFIED = 304;

type Repo = { archived?: boolean; name: string; private: boolean };
type Job = { labels: string[]; status: string };

const REPOS: Repo[] = [
  { name: "app", private: true },
  { name: "site", private: true },
  { archived: true, name: "old", private: true },
  { name: "oss", private: false },
];
const GROUPS = [
  { allows_public_repositories: false, default: true, id: 1, name: "Default", visibility: "all" },
  { allows_public_repositories: false, default: false, id: 3, name: "release", visibility: "selected" },
  { allows_public_repositories: true, default: false, id: 4, name: "private-only", visibility: "private" },
  { allows_public_repositories: false, default: false, id: 5, name: "odd", visibility: "custom" },
];
const RUNS: Record<string, { jobs: Job[]; run: number; status: string }[]> = {
  app: [
    {
      jobs: [
        { labels: RELEASE, status: "queued" },
        { labels: EITHER, status: "queued" },
        { labels: MACOS, status: "in_progress" },
      ],
      run: 11,
      status: "queued",
    },
  ],
  oss: [{ jobs: [{ labels: MACOS, status: "queued" }], run: 31, status: "queued" }],
  site: [{ jobs: [{ labels: MACOS, status: "queued" }], run: 21, status: "in_progress" }],
};

const fakes: FakeGitHub[] = [];

afterEach(async () => {
  await Promise.all(fakes.splice(0).map((fake) => fake.stop()));
});

function repository(repo: Repo) {
  return { archived: repo.archived ?? false, name: repo.name, owner: { login: "acme" }, private: repo.private };
}

function api(route: { hold?: (url: URL) => Promise<void>; missing?: string } = {}) {
  const answers = { modified: 0, unmodified: 0 };
  const body = (url: URL): unknown => {
    const path = url.pathname;
    if (path === "/orgs/acme/actions/runner-groups") return { runner_groups: GROUPS, total_count: GROUPS.length };
    if (path === "/orgs/acme/repos") return REPOS.map(repository);
    if (path === "/orgs/acme/actions/runner-groups/3/repositories") {
      return { repositories: REPOS.filter((repo) => ["app", "oss"].includes(repo.name)).map(repository) };
    }
    const runs = path.match(/^\/repos\/acme\/([a-z]+)\/actions\/runs$/);
    if (runs) {
      const status = url.searchParams.get("status");
      return {
        workflow_runs: (RUNS[runs[1] ?? ""] ?? [])
          .filter((run) => run.status === status)
          .map(({ run }) => ({ id: run })),
      };
    }
    const jobs = path.match(/^\/repos\/acme\/([a-z]+)\/actions\/runs\/(\d+)\/jobs$/);
    if (jobs) return { jobs: (RUNS[jobs[1] ?? ""] ?? []).find(({ run }) => run === Number(jobs[2]))?.jobs ?? [] };
    return undefined;
  };
  const fake = fakeGitHub(async (request, url) => {
    await route.hold?.(url);
    if (route.missing !== undefined && url.pathname.startsWith(`/repos/acme/${route.missing}/`)) return undefined;
    const data = body(url);
    if (data === undefined) return undefined;
    const etag = `W/"${Bun.hash(JSON.stringify(data)).toString(16)}"`;
    if (request.headers.get("if-none-match") === etag) {
      answers.unmodified++;
      return new Response(null, { headers: { etag }, status: NOT_MODIFIED });
    }
    answers.modified++;
    return Response.json(data, { headers: { etag } });
  });
  fakes.push(fake);
  const github = createGitHubClient({ apiUrl: fake.url, auth: { token: async () => "ghs_test" } });
  return { answers, fake, github };
}

function pool(
  github: GitHubClient,
  name: string,
  options: {
    clock?: { now(): number };
    labels: string[];
    priority: number;
    room?: number;
    runnerGroup?: string;
    url?: string;
  },
): PolledPool {
  return {
    labels: options.labels,
    pool: name,
    priority: options.priority,
    repositories: createPoolRepositories({
      clock: options.clock,
      github,
      pool: name,
      runnerGroup: options.runnerGroup,
      url: options.url ?? "https://github.com/acme",
    }),
    room: () => options.room ?? 2,
  };
}

const signal = () => new AbortController().signal;

async function until(check: () => boolean): Promise<void> {
  const deadline = Date.now() + 5_000;
  while (!check()) {
    if (Date.now() > deadline) throw new Error("Timed out waiting for the fake GitHub API");
    await Bun.sleep(5);
  }
}

describe("claiming queued jobs", () => {
  const pools = (releaseRoom: number, macosRoom: number) => [
    { labels: MACOS, pool: "macos", priority: 90, room: macosRoom },
    { labels: RELEASE, pool: "release", priority: 100, room: releaseRoom },
  ];
  const both = new Set(["macos", "release"]);

  test("counts a job both pools could take once, for the pool with the higher priority", () => {
    const counts = claimQueuedJobs(pools(2, 2), [{ admittedBy: both, labels: EITHER }]);
    expect(Object.fromEntries(counts)).toEqual({ macos: 0, release: 1 });
  });

  test("passes a job on to the next pool when the priority pool has no room, after jobs only it can take", () => {
    const jobs = [
      { admittedBy: both, labels: EITHER },
      { admittedBy: both, labels: RELEASE },
    ];
    expect(Object.fromEntries(claimQueuedJobs(pools(1, 2), jobs))).toEqual({ macos: 1, release: 1 });
    expect(Object.fromEntries(claimQueuedJobs(pools(0, 0), jobs))).toEqual({ macos: 0, release: 2 });
  });

  test("leaves a job to pools whose labels match and whose runner group admits its repository", () => {
    const jobs = [
      { admittedBy: new Set(["macos"]), labels: EITHER },
      { admittedBy: both, labels: ["self-hosted", "Linux"] },
      { admittedBy: new Set(["macos"]), labels: RELEASE },
    ];
    expect(Object.fromEntries(claimQueuedJobs(pools(2, 2), jobs))).toEqual({ macos: 1, release: 0 });
  });
});

describe("the queued job board", () => {
  test("reads the repositories each pool's runner group admits and gives every queued job to one pool", async () => {
    const { fake, github } = api();
    const board = createQueuedJobBoard({
      client: github,
      pools: [
        pool(github, "macos", { labels: MACOS, priority: 90, runnerGroup: "default" }),
        pool(github, "release", { labels: RELEASE, priority: 100, runnerGroup: "release" }),
      ],
    });

    const [macos, release] = await Promise.all([
      board.reader("macos").queued(signal()),
      board.reader("release").queued(signal()),
    ]);

    expect({ macos, release }).toEqual({ macos: 1, release: 2 });
    const paths = fake.requests.map((request) => request.path);
    expect(paths.filter((path) => path.startsWith("/repos/acme/app/actions/runs?"))).toHaveLength(2);
    expect(paths.some((path) => path.includes("/repos/acme/oss/") || path.includes("/repos/acme/old/"))).toBe(false);
    expect(() => board.reader("linux")).toThrow("not on the queued job board");
  });

  test("passes a shared job to the next pool while the priority pool has no room", async () => {
    const { github } = api();
    const board = createQueuedJobBoard({
      client: github,
      pools: [
        pool(github, "macos", { labels: MACOS, priority: 90, runnerGroup: "Default" }),
        pool(github, "release", { labels: RELEASE, priority: 100, room: 1, runnerGroup: "release" }),
      ],
    });

    expect(await board.reader("macos").queued(signal())).toBe(2);
    expect(await board.reader("release").queued(signal())).toBe(1);
  });

  test("repeats its reads with entity tags and re-reads the repositories only after their refresh time", async () => {
    const { answers, fake, github } = api();
    const clock = { ms: 0, now: () => clock.ms };
    const board = createQueuedJobBoard({
      client: github,
      clock,
      freshMs: 1,
      pools: [pool(github, "macos", { clock, labels: MACOS, priority: 90, runnerGroup: "Default" })],
    });
    const reader = board.reader("macos");

    expect(await reader.queued(signal())).toBe(2);
    const first = { ...answers };
    clock.ms = 1;
    expect(await reader.queued(signal())).toBe(2);
    expect(answers).toEqual({ modified: first.modified, unmodified: 6 });
    expect(await reader.queued(signal())).toBe(2);
    expect(answers.unmodified).toBe(6);

    clock.ms = REPOSITORY_REFRESH_MS + 1;
    const before = fake.requests.length;
    expect(await reader.queued(signal())).toBe(2);
    const repeated = fake.requests.slice(before).map((request) => request.path);
    expect(repeated).toContain("/orgs/acme/repos?type=all&per_page=100");
    expect(answers).toEqual({ modified: first.modified, unmodified: 14 });
  });

  test("keeps only private repositories for a private group and refuses a visibility it does not know", async () => {
    const { github } = api();
    const privateOnly = createPoolRepositories({
      github,
      pool: "macos",
      runnerGroup: "private-only",
      url: "https://github.com/acme",
    });
    expect(await privateOnly()).toEqual([
      { owner: "acme", repo: "app" },
      { owner: "acme", repo: "site" },
    ]);

    const odd = createPoolRepositories({ github, pool: "macos", runnerGroup: "odd", url: "https://github.com/acme" });
    await expect(odd()).rejects.toMatchObject({ _tag: "DemandError", problem: "runner-group-visibility" });
  });

  test("fails only the pool whose runner group is missing and reads a repository pool's own repository", async () => {
    const { fake, github } = api();
    const board = createQueuedJobBoard({
      client: github,
      pools: [
        pool(github, "ghost", { labels: RELEASE, priority: 100, runnerGroup: "missing" }),
        pool(github, "site", { labels: MACOS, priority: 50, url: "https://github.com/acme/site" }),
      ],
    });

    await expect(board.reader("ghost").queued(signal())).rejects.toMatchObject({ problem: "runner-group-missing" });
    expect(await board.reader("site").queued(signal())).toBe(1);
    expect(fake.requests.some((request) => request.path.startsWith("/repos/acme/app/"))).toBe(false);
  });

  test("fails only the pools that admit a repository it cannot read", async () => {
    const { github } = api({ missing: "site" });
    const board = createQueuedJobBoard({
      client: github,
      pools: [
        pool(github, "macos", { labels: MACOS, priority: 90, runnerGroup: "Default" }),
        pool(github, "release", { labels: RELEASE, priority: 100, runnerGroup: "release" }),
      ],
    });

    await expect(board.reader("macos").queued(signal())).rejects.toMatchObject({ status: 404 });
    expect(await board.reader("release").queued(signal())).toBe(2);
  });

  test("finishes a shared read for one pool when another pool's caller stops during it", async () => {
    const gate = Promise.withResolvers<void>();
    const { fake, github } = api({
      hold: async (url) => {
        if (url.pathname.endsWith("/actions/runs")) await gate.promise;
      },
    });
    const board = createQueuedJobBoard({
      client: github,
      pools: [
        pool(github, "macos", { labels: MACOS, priority: 90, runnerGroup: "Default" }),
        pool(github, "release", { labels: RELEASE, priority: 100, runnerGroup: "release" }),
      ],
    });
    const stopping = new AbortController();

    const macos = board.reader("macos").queued(stopping.signal);
    const release = board.reader("release").queued(signal());
    await until(() => fake.requests.some((request) => request.path.includes("/actions/runs?")));
    stopping.abort();
    gate.resolve();

    await expect(macos).rejects.toThrow();
    expect(await release).toBe(2);
  });

  test("stops a read when its caller stops and counts nothing from it", async () => {
    const { fake, github } = api();
    const board = createQueuedJobBoard({
      client: github,
      pools: [pool(github, "macos", { labels: MACOS, priority: 90, runnerGroup: "Default" })],
    });
    const controller = new AbortController();
    controller.abort();

    await expect(board.reader("macos").queued(controller.signal)).rejects.toThrow();
    expect(fake.requests.some((request) => request.path.includes("/actions/runs"))).toBe(false);
    expect(await board.reader("macos").queued(signal())).toBe(2);
  });
});
