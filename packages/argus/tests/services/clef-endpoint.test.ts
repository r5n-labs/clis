import { afterEach, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createAnalysis } from "../../src/composition/analysis";
import { loadConfig } from "../../src/config/loader";
import type { ApiPayload } from "../../src/domain/review-plan";
import { ProjectScanner } from "../../src/services/ProjectScanner";
import { RequestBatcher } from "../../src/services/RequestBatcher";
import { ReviewPlanner } from "../../src/services/ReviewPlanner";
import { ReviewRunner } from "../../src/services/ReviewRunner";
import { EvaluationStore, writeJson } from "../../src/storage/EvaluationStore";
import { questionFingerprint } from "../../src/storage/fingerprints";
import { cli, fixture, response } from "../helpers";

const CLEF_KEY = "clef-fixture-key";
const FLASH_KEY = "flash-fixture-key";
const TYPESAFE_KEY = "typesafe-fixture-key";
const ENDPOINT_PATH = "/self-hosted/systemone";
const REDIRECT_PATH = "/elsewhere";
const SERVER_ERROR = 503;
const FILES = 2;

type Pair = { url: string; key: string; secret: string; requestModel: string };
type Received = { method: string; path: string; authorization: string | null; model: string; payload: ApiPayload };
type Answer = (payload: ApiPayload) => Response;
type Fixture = ReturnType<typeof fixture>;

const CLEF: Pair = { url: "CLEF_API_URL", key: "CLEF_API_KEY", secret: CLEF_KEY, requestModel: "clef" };
const CLEF_FLASH: Pair = {
  url: "CLEF_FLASH_API_URL",
  key: "CLEF_FLASH_API_KEY",
  secret: FLASH_KEY,
  requestModel: "clef-flash",
};
const MODELS: [string, Pair][] = [
  ["clef", CLEF],
  ["@cf/cloudflare/clef", CLEF],
  ["clef-flash", CLEF_FLASH],
  ["@cf/cloudflare/clef-flash", CLEF_FLASH],
];
const PAIRS: [string, Pair][] = [
  ["clef", CLEF],
  ["clef-flash", CLEF_FLASH],
];

const servers: ReturnType<typeof Bun.serve>[] = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.stop(true)));
});

function endpoint(answer: Answer = (payload) => Response.json(response(payload))) {
  const received: Received[] = [];
  const redirected: string[] = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const { pathname } = new URL(request.url);
      if (pathname === REDIRECT_PATH) {
        redirected.push(request.headers.get("authorization") ?? "");
        return Response.json({});
      }
      const payload = (await request.json()) as ApiPayload;
      received.push({
        method: request.method,
        path: pathname,
        authorization: request.headers.get("authorization"),
        model: payload.model,
        payload,
      });
      return answer(payload);
    },
  });
  servers.push(server);
  return { url: `http://127.0.0.1:${server.port}${ENDPOINT_PATH}`, received, redirected };
}

function reviewFixture(model: string, files = 1): Fixture {
  const f = fixture();
  f.loaded.config.model = model;
  for (let index = 0; index < files; index++)
    f.write(`example${index}.ts`, `export function value${index}() { return ${index}; }`);
  writeJson(f.loaded.path, f.loaded.config);
  return f;
}

async function plan(f: Fixture, env: Record<string, string | undefined> = {}) {
  const result = await cli(f.directory, ["run", "--dry-run", "--config", f.loaded.path, "--json"], env);
  expect(result.code).toBe(0);
  return JSON.parse(result.stdout) as { model: string; summary: { pending: number } };
}

async function pending(f: Fixture, env: Record<string, string | undefined> = {}): Promise<number> {
  return (await plan(f, env)).summary.pending;
}

function run(f: Fixture, env: Record<string, string | undefined>, retries = 0) {
  return cli(f.directory, ["run", "--config", f.loaded.path, "--retries", String(retries), "--json"], env);
}

function keyedEnv(pair: Pair, url: string, key: string | undefined): Record<string, string | undefined> {
  return { [pair.url]: url, [pair.key]: key };
}

function pairEnv(pair: Pair, url: string): Record<string, string | undefined> {
  return keyedEnv(pair, url, pair.secret);
}

async function primeWorkersAiAnswers(f: Fixture): Promise<void> {
  const loaded = loadConfig(f.loaded.path);
  const store = new EvaluationStore(join(loaded.stateDir, "cache"));
  const reviewPlan = new ReviewPlanner(store).plan(
    await new ProjectScanner(createAnalysis()).scan(loaded),
    loaded.config,
  );
  await new ReviewRunner(store, { evaluate: async (payload) => response(payload) }).run(
    reviewPlan,
    new RequestBatcher().batches(reviewPlan, loaded.config),
  );
}

test.each(MODELS)(
  "%s sends every batch to its self-hosted URL with its bearer key and caches the System One answers",
  async (model, pair) => {
    const f = reviewFixture(model, FILES);
    const server = endpoint();
    const before = await plan(f, { [pair.url]: server.url });
    expect(before.model).toBe(`${pair.requestModel} (${pair.url})`);
    expect(before.summary.pending).toBe(FILES);
    const result = await run(f, pairEnv(pair, server.url));
    expect(result.code).toBe(0);
    expect(server.received).toHaveLength(FILES);
    for (const request of server.received)
      expect(request).toMatchObject({
        method: "POST",
        path: ENDPOINT_PATH,
        authorization: `Bearer ${pair.secret}`,
        model: pair.requestModel,
      });
    expect(new Set(server.received.map((request) => request.payload.state.source)).size).toBe(FILES);
    const output = result.stdout + result.stderr;
    expect(output).not.toContain(pair.secret);
    expect(output).not.toContain(server.url);
    expect(output).not.toContain("CLOUDFLARE");
    expect(JSON.parse(result.stdout).summary.pending).toBe(0);
    expect(await pending(f, { [pair.url]: server.url })).toBe(0);
  },
);

test.each(PAIRS)("a redirect from the %s endpoint is never followed", async (model, pair) => {
  const f = reviewFixture(model);
  const server = endpoint(() => new Response(null, { status: 302, headers: { location: REDIRECT_PATH } }));
  const result = await run(f, pairEnv(pair, server.url));
  expect(result.code).toBe(1);
  expect(JSON.parse(result.stdout).error._tag).toBe("RequestFailure");
  expect(server.received).toHaveLength(1);
  expect(server.redirected).toEqual([]);
  expect(await pending(f, { [pair.url]: server.url })).toBe(1);
});

test("each Clef model reads only its own pair of variables", async () => {
  const clefServer = endpoint();
  const flashServer = endpoint();
  const env = { ...pairEnv(CLEF, clefServer.url), ...pairEnv(CLEF_FLASH, flashServer.url) };
  const clef = reviewFixture("clef");
  expect((await run(clef, env)).code).toBe(0);
  expect(clefServer.received.map((request) => request.authorization)).toEqual([`Bearer ${CLEF_KEY}`]);
  expect(flashServer.received).toEqual([]);
  const flash = reviewFixture("clef-flash");
  expect((await run(flash, env)).code).toBe(0);
  expect(flashServer.received.map((request) => request.authorization)).toEqual([`Bearer ${FLASH_KEY}`]);
  expect(clefServer.received).toHaveLength(1);
  expect(clefServer.received.map((request) => request.model)).toEqual(["clef"]);
  expect(flashServer.received.map((request) => request.model)).toEqual(["clef-flash"]);
});

test("clef-flash stays on Cloudflare Workers AI when only the clef pair is set", async () => {
  const server = endpoint();
  const f = reviewFixture("clef-flash");
  const result = await run(f, pairEnv(CLEF, server.url));
  expect(result.code).toBe(1);
  expect(result.stdout + result.stderr).toContain("CLOUDFLARE_ACCOUNT_ID");
  expect(server.received).toEqual([]);
});

test("TYPESAFE_API_URL never routes a Clef model and the Clef variables never route a TypeSafe model", async () => {
  const typesafeServer = endpoint();
  const clefServer = endpoint();
  const flashServer = endpoint();
  const clef = reviewFixture("clef");
  const typesafeOnly = await run(clef, { TYPESAFE_API_URL: typesafeServer.url, TYPESAFE_API_KEY: TYPESAFE_KEY });
  expect(typesafeOnly.code).toBe(1);
  expect(typesafeOnly.stdout + typesafeOnly.stderr).toContain("CLOUDFLARE_ACCOUNT_ID");
  expect(typesafeServer.received).toEqual([]);
  const typesafe = reviewFixture("jev-1.13.0");
  const result = await run(typesafe, {
    TYPESAFE_API_URL: typesafeServer.url,
    TYPESAFE_API_KEY: TYPESAFE_KEY,
    ...pairEnv(CLEF, clefServer.url),
    ...pairEnv(CLEF_FLASH, flashServer.url),
  });
  expect(result.code).toBe(0);
  expect(typesafeServer.received.map((request) => request.authorization)).toEqual([`Bearer ${TYPESAFE_KEY}`]);
  expect(clefServer.received).toEqual([]);
  expect(flashServer.received).toEqual([]);
});

test.each(
  PAIRS.flatMap(([model, pair]) =>
    [undefined, "", "   ", "clef key", "clef\tkey"].map((key) => [model, key, pair] as const),
  ),
)("%s refuses a missing or malformed key (%j) before any request leaves", async (model, key, pair) => {
  const f = reviewFixture(model);
  const server = endpoint();
  const result = await run(f, keyedEnv(pair, server.url, key));
  expect(result.code).toBe(1);
  const { error } = JSON.parse(result.stdout);
  expect(error.message).toContain(pair.key);
  expect(result.stdout + result.stderr).not.toContain("CLOUDFLARE");
  expect(server.received).toEqual([]);
  expect(existsSync(join(f.store.directory, "run.lock"))).toBe(false);
  expect(await pending(f, keyedEnv(pair, server.url, key))).toBe(1);
});

test.each(
  PAIRS.flatMap(([model, pair]) =>
    [` ${pair.secret} `, `\t${pair.secret}\n`].map((key) => [model, key, pair] as const),
  ),
)("%s trims the whitespace around its key (%j) and sends the trimmed bearer token", async (model, key, pair) => {
  const f = reviewFixture(model);
  const server = endpoint();
  const result = await run(f, keyedEnv(pair, server.url, key));
  expect(result.code).toBe(0);
  expect(server.received.map((request) => request.authorization)).toEqual([`Bearer ${pair.secret}`]);
  expect(result.stdout + result.stderr).not.toContain(pair.secret);
});

test.each(PAIRS.flatMap(([model, pair]) => [401, 403].map((status) => [model, status, pair] as const)))(
  "%s reports HTTP %d as a credential failure that names its key",
  async (model, status, pair) => {
    const f = reviewFixture(model);
    const server = endpoint(() => new Response("denied", { status }));
    const result = await run(f, pairEnv(pair, server.url), 1);
    expect(result.code).toBe(1);
    const { error } = JSON.parse(result.stdout);
    expect(error._tag).toBe("RequestFailure");
    expect(error.hint).toContain(`Check ${pair.key}`);
    expect(result.stdout + result.stderr).not.toContain(pair.secret);
    expect(server.received).toHaveLength(1);
    expect(await pending(f, { [pair.url]: server.url })).toBe(1);
  },
);

test.each([
  ["a Cloudflare envelope", (payload: ApiPayload) => Response.json({ success: true, result: response(payload) })],
  [
    "question ids that do not match the request",
    (payload: ApiPayload) => Response.json({ ...response(payload), answers: {} }),
  ],
  [
    "choices that do not match the request",
    (payload: ApiPayload) => {
      const valid = response(payload);
      const answers = Object.fromEntries(
        Object.keys(valid.answers).map((key) => [
          key,
          { type: "choice", choice: "other", confidence: 1, probabilities: { other: 1 } },
        ]),
      );
      return Response.json({ ...valid, answers });
    },
  ],
])("a response with %s is rejected after one request and nothing is saved", async (_name, answer) => {
  for (const [model, pair] of PAIRS) {
    const f = reviewFixture(model);
    const server = endpoint(answer);
    const result = await run(f, pairEnv(pair, server.url));
    expect(result.code).toBe(1);
    expect(JSON.parse(result.stdout).error).toMatchObject({ _tag: "RequestFailure" });
    expect(result.stdout + result.stderr).toContain("returned an invalid response");
    expect(server.received).toHaveLength(1);
    expect(await pending(f, { [pair.url]: server.url })).toBe(1);
  }
});

test.each(PAIRS)("an HTTP 5xx from the %s endpoint is retried once with --retries 1", async (model, pair) => {
  const f = reviewFixture(model);
  const server = endpoint(() => new Response("unavailable", { status: SERVER_ERROR }));
  const result = await run(f, pairEnv(pair, server.url), 1);
  expect(result.code).toBe(1);
  expect(JSON.parse(result.stdout).error._tag).toBe("RequestFailure");
  expect(server.received).toHaveLength(2);
  expect(await pending(f, { [pair.url]: server.url })).toBe(1);
});

test.each(PAIRS)("answers from the %s URL keep their own cache identity", async (model, pair) => {
  const f = reviewFixture(model);
  const server = endpoint();
  expect((await run(f, pairEnv(pair, server.url))).code).toBe(0);
  expect(await pending(f, { [pair.url]: server.url })).toBe(0);
  expect(await pending(f)).toBe(1);
  expect(await pending(f, { [pair.url]: "http://127.0.0.1:9/other/systemone" })).toBe(1);
  const rotated = await run(f, keyedEnv(pair, server.url, "rotated-key"));
  expect(rotated.code).toBe(0);
  expect(server.received).toHaveLength(1);
});

test.each(PAIRS)(
  "%s names its URL variable in the progress line and the report while its cache identity stays the same",
  async (model, pair) => {
    const f = reviewFixture(model);
    expect((await plan(f)).model).toBe(`@cf/cloudflare/${pair.requestModel}`);
    const server = endpoint();
    const label = `${pair.requestModel} (${pair.url})`;
    const result = await run(f, pairEnv(pair, server.url));
    expect(result.code).toBe(0);
    expect(result.stderr).toContain(`Reviewing 1 requests with ${label}…`);
    const document = JSON.parse(result.stdout);
    expect(document.model).toBe(label);
    expect(JSON.parse(readFileSync(document.reportPath, "utf8")).model).toBe(label);
    expect(result.stdout + result.stderr).not.toContain(server.url);
    const created = await cli(f.directory, ["report", "create", "--config", f.loaded.path, "--json"], {
      [pair.url]: server.url,
    });
    expect(JSON.parse(created.stdout).model).toBe(label);
    const [question] = f.loaded.config.questions.methods;
    if (!question) throw new Error("Missing question");
    const [check] = document.results;
    expect(check.questionHash).toBe(questionFingerprint(question, `@cf/cloudflare/${pair.requestModel}`, server.url));
    expect(check.evaluation.model).toBe(pair.requestModel);
    expect(await pending(f, { [pair.url]: server.url })).toBe(0);
    expect(await pending(f)).toBe(1);
  },
);

test.each(PAIRS)("Workers AI answers for %s are pending while its URL is set", async (model, pair) => {
  const f = reviewFixture(model);
  await primeWorkersAiAnswers(f);
  expect(await pending(f)).toBe(0);
  expect(await pending(f, { [pair.url]: "http://127.0.0.1:9/self-hosted/systemone" })).toBe(1);
  expect(await pending(f, { [pair.url]: "" })).toBe(0);
});
