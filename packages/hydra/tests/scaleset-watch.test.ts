import { afterEach, describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { API_URL_ENV } from "../src/github";
import { SCALESET_UPSTREAM } from "../src/github/scaleset";
import { type FakeGitHub, fakeGitHub } from "./helpers/fake-github";

type FakeRelease = { draft?: boolean; prerelease?: boolean; tag_name: string };
type FakeIssue = { body: string; labels: string[]; number: number; state: "closed" | "open"; title: string };
type Watch = { exitCode: number; stderr: string; stdout: string };
type Refusals = { issues?: number | undefined; releases?: number | undefined };

const SCRIPT_PATH = resolve(import.meta.dir, "../scripts/scaleset-watch.ts");
const REPOSITORY = "acme/clis";
const TOKEN = "test-token-value";
const SUCCESS = 0;
const FAILURE = 1;
const HTTP_CREATED = 201;
const HTTP_FORBIDDEN = 403;
const FIRST_ISSUE = 41;
const LISTED_TAG = /^- \[([^\]]+)\]/gm;
const PINNED = `${SCALESET_UPSTREAM.repository} ${SCALESET_UPSTREAM.tag}`;
const [MAJOR = 0, MINOR = 0, PATCH = 0] = SCALESET_UPSTREAM.tag.replace(/^v/, "").split(".").map(Number);

function newer(minorStep: number, patch = 0): string {
  return `v${MAJOR}.${MINOR + minorStep}.${patch}`;
}

const servers: FakeGitHub[] = [];

afterEach(async () => {
  for (const server of servers.splice(0)) await server.stop();
});

function refuse(status: number): Response {
  return Response.json({ message: `token ${TOKEN} may not do this` }, { status });
}

function service(initial: FakeRelease[], refusals: Refusals = {}) {
  const releases = [...initial];
  const issues: FakeIssue[] = [];
  const labels = new Set<string>();
  const upstream = `/repos/${SCALESET_UPSTREAM.repository}`;
  const own = `/repos/${REPOSITORY}`;

  const github = fakeGitHub(async (request, url) => {
    const route = `${request.method} ${url.pathname}`;
    if (route === `GET ${upstream}/releases`) {
      return refusals.releases === undefined ? Response.json(releases) : refuse(refusals.releases);
    }
    if (route === `GET ${own}/issues`) {
      const state = url.searchParams.get("state") ?? "open";
      const label = url.searchParams.get("labels");
      return Response.json(
        issues.filter(
          (issue) => (state === "all" || issue.state === state) && (label === null || issue.labels.includes(label)),
        ),
      );
    }
    const labelName = url.pathname.slice(`${own}/labels/`.length);
    if (request.method === "GET" && url.pathname.startsWith(`${own}/labels/`) && labels.has(labelName)) {
      return Response.json({ name: labelName });
    }
    if (route === `POST ${own}/labels`) {
      const { name } = (await request.json()) as { name: string };
      labels.add(name);
      return Response.json({ name }, { status: HTTP_CREATED });
    }
    if (route === `POST ${own}/issues`) {
      if (refusals.issues !== undefined) return refuse(refusals.issues);
      const input = (await request.json()) as Pick<FakeIssue, "body" | "labels" | "title">;
      const issue: FakeIssue = { ...input, number: FIRST_ISSUE + issues.length, state: "open" };
      issues.push(issue);
      const html_url = `https://github.com/${REPOSITORY}/issues/${issue.number}`;
      return Response.json({ html_url, number: issue.number }, { status: HTTP_CREATED });
    }
    return undefined;
  });
  servers.push(github);
  return { github, issues, labels, releases };
}

async function watch(github: FakeGitHub, env: Record<string, string> = {}): Promise<Watch> {
  const proc = Bun.spawn([process.execPath, SCRIPT_PATH], {
    env: {
      GITHUB_REPOSITORY: REPOSITORY,
      GITHUB_TOKEN: TOKEN,
      HOME: process.env.HOME ?? "",
      PATH: process.env.PATH ?? "",
      [API_URL_ENV]: github.url,
      ...env,
    },
    stderr: "pipe",
    stdout: "pipe",
  });
  const [exitCode, stdout, stderr] = await Promise.all([
    proc.exited,
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  return { exitCode, stderr, stdout };
}

function writes(github: FakeGitHub): string[] {
  return github.requests.filter((request) => request.method !== "GET").map((request) => request.path);
}

describe("scale set client watch", () => {
  test("opens one issue for the newest stable release newer than the pinned tag", async () => {
    const { github, issues, labels } = service([
      { tag_name: "v0.0.0" },
      { tag_name: SCALESET_UPSTREAM.tag },
      { tag_name: newer(0, PATCH + 1) },
      { tag_name: newer(2) },
      { tag_name: newer(10) },
      { draft: true, tag_name: newer(20) },
      { prerelease: true, tag_name: newer(30) },
      { tag_name: `${newer(40)}-rc.1` },
      { tag_name: "nightly" },
    ]);

    const result = await watch(github);

    expect(result).toMatchObject({ exitCode: SUCCESS, stderr: "" });
    expect(result.stdout).toContain(`${newer(10)} is newer than the pinned ${PINNED}; opened issue #${FIRST_ISSUE}`);
    expect(issues).toHaveLength(1);
    const [issue] = issues;
    expect(issue?.title).toContain(`${SCALESET_UPSTREAM.repository} ${newer(10)}`);
    expect(issue?.labels).toEqual([...labels]);
    expect(labels.size).toBe(1);
    expect([...(issue?.body ?? "").matchAll(LISTED_TAG)].map((match) => match[1])).toEqual([
      newer(10),
      newer(2),
      newer(0, PATCH + 1),
    ]);
    expect(issue?.body).toContain(`compare/${SCALESET_UPSTREAM.tag}...${newer(10)}`);
    expect(github.requests.every((request) => request.authorization === `Bearer ${TOKEN}`)).toBe(true);
    expect(writes(github).filter((path) => path.startsWith(`/repos/${SCALESET_UPSTREAM.repository}/`))).toEqual([]);
  });

  test("writes nothing while no stable release is newer than the pinned tag", async () => {
    const { github } = service([
      { tag_name: "v0.0.0" },
      { tag_name: SCALESET_UPSTREAM.tag },
      { draft: true, tag_name: newer(1) },
      { prerelease: true, tag_name: newer(2) },
    ]);

    const result = await watch(github);

    expect(result.exitCode).toBe(SUCCESS);
    expect(result.stdout).toContain(`No stable release is newer than the pinned ${PINNED}`);
    expect(writes(github)).toEqual([]);
  });

  test("reports each newest tag once across runs, even after its issue is closed", async () => {
    const { github, issues, releases } = service([{ tag_name: newer(1) }]);

    expect((await watch(github)).exitCode).toBe(SUCCESS);
    expect(issues).toHaveLength(1);
    for (const issue of issues) issue.state = "closed";

    const rerun = await watch(github);
    expect(rerun.exitCode).toBe(SUCCESS);
    expect(rerun.stdout).toContain(`issue #${FIRST_ISSUE} already tracks it`);
    expect(issues).toHaveLength(1);

    releases.push({ tag_name: newer(2) });
    const next = await watch(github);
    expect(next.exitCode).toBe(SUCCESS);
    expect(issues.map((issue) => issue.title.includes(newer(2)))).toEqual([false, true]);
    expect(writes(github).filter((path) => path.endsWith("/labels"))).toHaveLength(1);
  });

  test.each([
    ["without a token", { GITHUB_TOKEN: "" }, "GITHUB_TOKEN is not set"],
    ["with a repository that leaves owner/name", { GITHUB_REPOSITORY: "acme/.." }, "GITHUB_REPOSITORY must be"],
    ["with an API root that is not https or loopback", { [API_URL_ENV]: "http://example.com" }, API_URL_ENV],
  ])("refuses to run %s and sends nothing", async (_, env, message) => {
    const { github } = service([{ tag_name: newer(1) }]);

    const result = await watch(github, env);

    expect(result.exitCode).toBe(FAILURE);
    expect(result.stderr).toContain(message);
    expect(github.requests).toEqual([]);
  });

  test("fails the run on an API error and keeps the token out of its output", async () => {
    const { github } = service([], { releases: HTTP_FORBIDDEN });

    const result = await watch(github);

    expect(result.exitCode).toBe(FAILURE);
    expect(result.stderr).toContain(`List the releases of ${SCALESET_UPSTREAM.repository} failed`);
    expect(`${result.stdout}${result.stderr}`).not.toContain(TOKEN);
    expect(writes(github)).toEqual([]);
  });

  test("fails the run when the issue cannot be opened, then opens it once on a later run", async () => {
    const refusals: Refusals = { issues: HTTP_FORBIDDEN };
    const { github, issues } = service([{ tag_name: newer(1) }], refusals);

    const result = await watch(github);
    expect(result.exitCode).toBe(FAILURE);
    expect(result.stderr).toContain(`Open an issue in ${REPOSITORY} failed`);
    expect(`${result.stdout}${result.stderr}`).not.toContain(TOKEN);
    expect(issues).toEqual([]);

    refusals.issues = undefined;
    expect((await watch(github)).exitCode).toBe(SUCCESS);
    expect((await watch(github)).stdout).toContain(`issue #${FIRST_ISSUE} already tracks it`);
    expect(issues).toHaveLength(1);
  });
});
