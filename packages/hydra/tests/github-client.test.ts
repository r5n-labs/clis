import { afterEach, describe, expect, test } from "bun:test";
import { array, number, object, string } from "banditypes";
import {
  API_URL_ENV,
  createEtagCache,
  createGitHubClient,
  DEFAULT_API_URL,
  GitHubApiError,
  resolveApiUrl,
} from "../src/github";
import { droppingServer, type FakeGitHub, type FakeRoute, fakeGitHub } from "./helpers/fake-github";

const TOKEN = "test-token-value";
const FOUND = 302;
const SERVER_ERROR = 503;
const BAD_GATEWAY = 502;
const FORBIDDEN = 403;
const TOO_MANY = 429;
const HOUR_SECONDS = 3_600;
const MS_PER_SECOND = 1_000;
const RETRY_ATTEMPTS = 3;
const NOT_MODIFIED = 304;
const idSchema = object({ id: number() });
const fakes: FakeGitHub[] = [];

function client(route: FakeRoute, base = "") {
  const fake = fakeGitHub(route);
  fakes.push(fake);
  return { api: createGitHubClient({ apiUrl: `${fake.url}${base}`, auth: { token: async () => TOKEN } }), fake };
}

async function failure(promise: Promise<unknown>): Promise<GitHubApiError> {
  const error = await promise.then(
    () => undefined,
    (cause: unknown) => cause,
  );
  if (!(error instanceof GitHubApiError)) throw new Error(`Expected a GitHubApiError, got ${String(error)}`);
  return error;
}

afterEach(async () => {
  await Promise.all(fakes.splice(0).map((fake) => fake.stop()));
});

describe("GitHub API client", () => {
  test.each([401, 404, 422])(
    "reports a %i with operation, method, path and status but never the token",
    async (status) => {
      const { api, fake } = client(() =>
        Response.json({ message: `Bearer ${TOKEN} refused; ghs_${"a".repeat(36)} too` }, { status }),
      );

      const error = await failure(
        api.request({
          method: "POST",
          operation: "Mint a token",
          path: "/orgs/acme/actions/runners/x",
          schema: idSchema,
        }),
      );

      expect(error).toMatchObject({
        method: "POST",
        operation: "Mint a token",
        path: "/orgs/acme/actions/runners/x",
        status,
      });
      expect(error.message).toStartWith(`Mint a token failed: POST /orgs/acme/actions/runners/x returned ${status}`);
      expect(error.message).toContain("[redacted] refused");
      expect(error.message).not.toContain(TOKEN);
      expect(error.message).not.toContain("ghs_");
      expect(fake.requests).toHaveLength(1);
      expect(fake.requests[0]?.authorization).toBe(`Bearer ${TOKEN}`);
    },
  );

  test("retries a server error on a GET and returns the later answer", async () => {
    let calls = 0;
    const { api, fake } = client(() =>
      ++calls === 1 ? new Response("down", { status: BAD_GATEWAY }) : Response.json({ id: 7 }),
    );

    expect(await api.request({ operation: "Read", path: "/runners/7", schema: idSchema })).toEqual({ id: 7 });
    expect(fake.requests).toHaveLength(2);
  });

  test("gives up on a server error after its attempts and never retries a POST that is not idempotent", async () => {
    const { api, fake } = client(() => new Response("down", { status: SERVER_ERROR }));

    expect((await failure(api.request({ operation: "Read", path: "/a", schema: idSchema }))).status).toBe(SERVER_ERROR);
    expect(fake.requests).toHaveLength(RETRY_ATTEMPTS);
    fake.requests.length = 0;

    await failure(api.request({ method: "POST", operation: "Create", path: "/b", schema: idSchema }));
    expect(fake.requests).toHaveLength(1);
  });

  test("waits out a short rate limit, even on a POST, and stops at once on a long one", async () => {
    let calls = 0;
    const reset = Math.floor(Date.now() / MS_PER_SECOND) + HOUR_SECONDS;
    const { api, fake } = client((_request, url) => {
      if (url.pathname === "/long") {
        return Response.json(
          { message: "API rate limit exceeded" },
          { headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(reset) }, status: FORBIDDEN },
        );
      }
      return ++calls === 1
        ? Response.json({ message: "slow down" }, { headers: { "retry-after": "0" }, status: TOO_MANY })
        : Response.json({ id: 1 });
    });

    expect(await api.request({ method: "POST", operation: "Create", path: "/short", schema: idSchema })).toEqual({
      id: 1,
    });
    expect(fake.requests).toHaveLength(2);

    const error = await failure(api.request({ operation: "List", path: "/long", schema: idSchema }));
    expect(error.status).toBe(FORBIDDEN);
    expect(error.message).toContain(`rate limited until ${new Date(reset * MS_PER_SECOND).toISOString()}`);
    expect(fake.requests.map((request) => request.path)).toEqual(["/short", "/short", "/long"]);
  });

  test("follows next links beneath the API root and refuses one that leaves it", async () => {
    const { api, fake } = client((request, url) => {
      const page = Number(url.searchParams.get("page") ?? "1");
      const origin = new URL(request.url).origin;
      const next =
        url.pathname === "/api/v3/escape"
          ? "https://elsewhere.example/api/v3/escape?page=2"
          : `${origin}/api/v3/list?page=${page + 1}`;
      return Response.json(
        { runners: [{ id: page }], total_count: 2 },
        { headers: page < 2 || url.pathname.endsWith("escape") ? { link: `<${next}>; rel="next"` } : {} },
      );
    }, "/api/v3");

    expect(await api.paginate({ item: idSchema, key: "runners", operation: "List runners", path: "/list" })).toEqual([
      { id: 1 },
      { id: 2 },
    ]);
    expect(fake.requests.map((request) => request.path)).toEqual(["/api/v3/list?per_page=100", "/api/v3/list?page=2"]);

    const error = await failure(api.paginate({ item: idSchema, key: "runners", operation: "List", path: "/escape" }));
    expect(error.message).toContain("refused a next page outside the API root");
  });

  test("repeats a listing with the entity tag of each page and reuses a page GitHub has not modified", async () => {
    const tags: (string | null)[] = [];
    let changed = false;
    const { api } = client((request, url) => {
      const page = Number(url.searchParams.get("page") ?? "1");
      const etag = `W/"page-${page}-${changed && page === 2 ? "b" : "a"}"`;
      tags.push(request.headers.get("if-none-match"));
      if (request.headers.get("if-none-match") === etag) return new Response(null, { status: NOT_MODIFIED });
      const next = `${new URL(request.url).origin}/list?page=2`;
      return Response.json(
        { runners: [{ id: changed && page === 2 ? 3 : page }] },
        { headers: { etag, ...(page === 1 ? { link: `<${next}>; rel="next"` } : {}) } },
      );
    });
    const cache = createEtagCache<{ id: number }>();
    const list = () =>
      api.paginate({ cache, item: idSchema, key: "runners", operation: "List runners", path: "/list" });

    expect(await list()).toEqual([{ id: 1 }, { id: 2 }]);
    expect(await list()).toEqual([{ id: 1 }, { id: 2 }]);
    changed = true;
    expect(await list()).toEqual([{ id: 1 }, { id: 3 }]);

    expect(tags).toEqual([null, null, 'W/"page-1-a"', 'W/"page-2-a"', 'W/"page-1-a"', 'W/"page-2-a"']);
  });

  test("sends no entity tag without a cache, keeps none that is malformed and reports a stray 304", async () => {
    const tags: (string | null)[] = [];
    let etag = '"two words"';
    const { api } = client((request) => {
      tags.push(request.headers.get("if-none-match"));
      if (request.headers.get("if-none-match") !== null) return new Response(null, { status: NOT_MODIFIED });
      return Response.json([{ id: 1 }], { headers: { etag } });
    });
    const cache = createEtagCache<{ id: number }>();

    await api.paginate({ cache, item: idSchema, operation: "List", path: "/list" });
    await api.paginate({ cache, item: idSchema, operation: "List", path: "/list" });
    etag = '"good"';
    await api.paginate({ item: idSchema, operation: "List", path: "/list" });
    expect(tags).toEqual([null, null, null]);

    const stray = client(() => new Response(null, { status: NOT_MODIFIED }));
    const error = await failure(stray.api.request({ operation: "Read", path: "/thing", schema: idSchema }));
    expect(error.status).toBe(NOT_MODIFIED);
  });

  test("forgets the least recently used pages beyond its limit", () => {
    const cache = createEtagCache<number>(2);
    cache.set("a", { etag: '"a"', items: [1] });
    cache.set("b", { etag: '"b"', items: [2] });
    expect(cache.get("a")?.items).toEqual([1]);
    cache.set("c", { etag: '"c"', items: [3] });

    expect(cache.get("b")).toBeUndefined();
    expect(cache.get("a")?.etag).toBe('"a"');
    expect(cache.get("c")?.etag).toBe('"c"');
  });

  test("describes a response of the wrong shape without echoing its body", async () => {
    const { api } = client(() => Response.json({ secret: TOKEN, tags: ["x"] }));

    const error = await failure(
      api.request({ operation: "Read", path: "/x", schema: object({ tags: array(number()), title: string() }) }),
    );

    expect(error.message).toBe("Read failed: GET /x returned 200 (the response has an unexpected shape)");
  });

  test("stops at once on an exhausted rate limit without a reset time", async () => {
    const { api, fake } = client(() =>
      Response.json(
        { message: "API rate limit exceeded" },
        { headers: { "x-ratelimit-remaining": "0" }, status: FORBIDDEN },
      ),
    );

    const error = await failure(api.request({ operation: "List", path: "/limited", schema: idSchema }));

    expect(error.status).toBe(FORBIDDEN);
    expect(error.message).toContain("rate limited; API rate limit exceeded");
    expect(fake.requests).toHaveLength(1);
  });

  test("reports a redirect instead of following it", async () => {
    const { api, fake } = client((request, url) =>
      url.pathname === "/moved"
        ? new Response(null, { headers: { location: `${new URL(request.url).origin}/target` }, status: FOUND })
        : Response.json({ id: 1 }),
    );

    const error = await failure(api.request({ operation: "Read", path: "/moved", schema: idSchema }));

    expect(error.status).toBe(FOUND);
    expect(fake.requests.map((request) => request.path)).toEqual(["/moved"]);
  });

  test("retries a dropped connection on a GET but never on a POST", async () => {
    const server = droppingServer();
    try {
      const api = createGitHubClient({ apiUrl: server.url, auth: { token: async () => TOKEN } });

      const read = await failure(api.request({ operation: "Read", path: "/a", schema: idSchema }));
      expect(read.status).toBeUndefined();
      expect(read.message).toStartWith("Read failed: GET /a got no response");
      expect(server.connections()).toBe(RETRY_ATTEMPTS);

      const create = await failure(api.request({ method: "POST", operation: "Create", path: "/b", schema: idSchema }));
      expect(create.status).toBeUndefined();
      expect(server.connections()).toBe(RETRY_ATTEMPTS + 1);
    } finally {
      server.stop();
    }
  });

  test.each([
    { env: {}, expected: DEFAULT_API_URL },
    { env: { [API_URL_ENV]: "https://ghe.example/api/v3/" }, expected: "https://ghe.example/api/v3" },
    { env: { [API_URL_ENV]: "http://127.0.0.1:8080" }, expected: "http://127.0.0.1:8080" },
    { env: { [API_URL_ENV]: "http://[::1]:8080" }, expected: "http://[::1]:8080" },
    { env: { [API_URL_ENV]: "http://localhost:8080" }, expected: undefined },
    { env: { [API_URL_ENV]: "http://api.example" }, expected: undefined },
    { env: { [API_URL_ENV]: "https://user:pass@api.example" }, expected: undefined },
    { env: { [API_URL_ENV]: "not a url" }, expected: undefined },
  ])("accepts only API roots it may send tokens to: %j", ({ env, expected }) => {
    if (expected) {
      expect(resolveApiUrl(env)).toBe(expected);
      return;
    }
    expect(() => resolveApiUrl(env)).toThrow(API_URL_ENV);
  });
});
