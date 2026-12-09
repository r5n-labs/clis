import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Exit } from "@r5n/cli-core";
import { CASES } from "../../benchmarks/cases";
import { createAnalysis } from "../../src/composition/analysis";
import { loadConfig } from "../../src/config/loader";
import type { Question } from "../../src/domain/question";
import type { ApiPayload } from "../../src/domain/review-plan";
import { createEvaluator, endpointIdentity } from "../../src/providers/create-evaluator";
import { ProjectScanner } from "../../src/services/ProjectScanner";
import { RequestBatcher } from "../../src/services/RequestBatcher";
import { ReviewPlanner } from "../../src/services/ReviewPlanner";
import { ReviewRunner } from "../../src/services/ReviewRunner";
import { EvaluationStore, writeJson } from "../../src/storage/EvaluationStore";
import { contextFingerprint, fingerprint, questionFingerprint } from "../../src/storage/fingerprints";
import { cli, fixture, response, runCommand } from "../helpers";

const KEY = "fixture-key";
const SECRET = "hunter2";
const MODEL = "jev-1.13.0";
const DEFAULT_ENDPOINT = "https://api.typesafe.ai/v1/systemone";
const ACCOUNT = "0123456789abcdef0123456789abcdef";
const TYPESAFE_HINT =
  "Set TYPESAFE_API_URL to an https URL such as https://typesafe.example/v1/systemone, or unset it to use the default endpoint";
const BENCHMARK = resolve(import.meta.dir, "../../benchmarks/run.ts");
const LEGACY_QUESTION_FINGERPRINT = "646906322e8e5d9cd2e2c2add283dde4c7749b4c264a2648be3dec93a209f7a0";
const LEGACY_QUESTION: Question = {
  id: "naming",
  type: "choice",
  instructions: "Does the name describe what the code does?",
  criteria: { misleading: "The name suggests different behaviour", clear: "The name describes the behaviour" },
  context: "target",
  contextFiles: [],
  include: ["**"],
  hasComments: false,
  flag: ["misleading"],
  minConfidence: 0.5,
};
const CLEF_QUESTION_FINGERPRINTS: [string, string][] = [
  ["clef", "fe25cb008c4f8c2cc3668f0aaee4a80a4fc9c270360f392a9e9fb63684772a78"],
  ["@cf/cloudflare/clef", "fe25cb008c4f8c2cc3668f0aaee4a80a4fc9c270360f392a9e9fb63684772a78"],
  ["clef-flash", "6aafe6a0ef7fac14f89f067dcac4bb751912dcb99038621082bfe76008c6cdfb"],
];
const CLEF_REQUEST_IDENTITIES: [string, string][] = [
  ["clef", "9464f65c871c39d8b51a74c600077649388f6e8da53438ff849ef351aaaae465"],
  ["@cf/cloudflare/clef", "9464f65c871c39d8b51a74c600077649388f6e8da53438ff849ef351aaaae465"],
  ["clef-flash", "0ed5b4b36dad83b47fe69d57b45c9768f053de6fb0b0ad4f52353f27f8645927"],
];

type UrlVariable = { name: string; key: string; model: string };

const TYPESAFE: UrlVariable = { name: "TYPESAFE_API_URL", key: "TYPESAFE_API_KEY", model: MODEL };
const CLEF: UrlVariable = { name: "CLEF_API_URL", key: "CLEF_API_KEY", model: "clef" };
const CLEF_FLASH: UrlVariable = { name: "CLEF_FLASH_API_URL", key: "CLEF_FLASH_API_KEY", model: "clef-flash" };
const URL_VARIABLES = [TYPESAFE, CLEF, CLEF_FLASH];
const CLEF_VARIABLES = [CLEF, CLEF_FLASH];

const INVALID_URLS: [string, string][] = [
  ["llm.example.com/v1", "must be an absolute URL"],
  ["/custom/systemone", "must be an absolute URL"],
  ["http://typesafe.example/v1", "must use https unless it targets localhost, 127.0.0.0/8 or ::1"],
  ["http://10.0.0.5:8080/v1", "must use https unless it targets localhost, 127.0.0.0/8 or ::1"],
  ["http://localhost.example.com/v1", "must use https unless it targets localhost, 127.0.0.0/8 or ::1"],
  ["http://128.0.0.1/v1", "must use https unless it targets localhost, 127.0.0.0/8 or ::1"],
  ["ftp://typesafe.example/v1", "must use https"],
  ["file:///etc/passwd", "must use https"],
  [`https://user:${SECRET}@typesafe.example/v1`, "must not contain a username or password"],
  [`http://user:${SECRET}@127.0.0.1:8080/v1`, "must not contain a username or password"],
  [`https://${SECRET}@typesafe.example/v1`, "must not contain a username or password"],
  ["https://@typesafe.example/v1", "must not contain a username or password"],
  [`https://typesafe.example/v1#${SECRET}`, "must not contain a fragment"],
  ["https://typesafe.example/v1#", "must not contain a fragment"],
  [`https://typesafe.example/v1?token=${SECRET}`, "must not contain a query string"],
  ["https://typesafe.example/v1?", "must not contain a query string"],
  ["https://typesafe.example/v1 x", "must not contain whitespace or control characters"],
  ["https://type\nsafe.example/v1", "must not contain whitespace or control characters"],
];

const VALID_URLS: [string, string][] = [
  ["https://llm.example.com/v1/systemone", "https://llm.example.com/v1/systemone"],
  ["  https://llm.example.com/v1/systemone\n", "https://llm.example.com/v1/systemone"],
  ["https://llm.example.com", "https://llm.example.com/"],
  ["http://127.0.0.1:8080/v1", "http://127.0.0.1:8080/v1"],
  ["http://127.8.9.10/v1", "http://127.8.9.10/v1"],
  ["http://localhost:8080", "http://localhost:8080/"],
  ["http://[::1]:8080/v1", "http://[::1]:8080/v1"],
];

const INVALID_CASES = URL_VARIABLES.flatMap((variable) =>
  INVALID_URLS.map(([url, reason]) => [variable.name, url, reason, variable] as const),
);
const VALID_CASES = URL_VARIABLES.flatMap((variable) =>
  VALID_URLS.map(([url, normalised]) => [variable.name, url, normalised, variable] as const),
);

const servers: ReturnType<typeof Bun.serve>[] = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.stop(true)));
});

type Received = { path: string; authorization: string | null; payload: ApiPayload };

function endpointFixture(answer: (payload: ApiPayload) => Response = (payload) => Response.json(response(payload))) {
  const received: Received[] = [];
  const elsewhere: string[] = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const { pathname } = new URL(request.url);
      if (pathname === "/elsewhere") {
        elsewhere.push(pathname);
        return Response.json({});
      }
      const payload = (await request.json()) as ApiPayload;
      received.push({ path: pathname, authorization: request.headers.get("authorization"), payload });
      return answer(payload);
    },
  });
  servers.push(server);
  return { url: `http://127.0.0.1:${server.port}/custom/systemone`, received, elsewhere };
}

function reviewFixture(model = MODEL) {
  const f = fixture();
  f.loaded.config.model = model;
  f.write("example.ts", "export function value() { return 1; }");
  writeJson(f.loaded.path, f.loaded.config);
  return f;
}

function failure(run: () => unknown): Exit {
  try {
    run();
  } catch (error) {
    if (error instanceof Exit) return error;
    throw error;
  }
  throw new Error("Expected a failure");
}

async function pending(f: ReturnType<typeof fixture>, env: Record<string, string> = {}): Promise<number> {
  const result = await cli(f.directory, ["run", "--dry-run", "--config", f.loaded.path, "--json"], env);
  expect(result.code).toBe(0);
  return JSON.parse(result.stdout).summary.pending;
}

function run(f: ReturnType<typeof fixture>, env: Record<string, string>) {
  return cli(f.directory, ["run", "--config", f.loaded.path, "--retries", "0", "--json"], env);
}

function expectHint(variable: string, hint: string | undefined): void {
  if (variable === TYPESAFE.name) {
    expect(hint).toBe(TYPESAFE_HINT);
    return;
  }
  expect(hint).toContain(variable);
  expect(hint).toContain("unset");
  expect(hint).toContain("Cloudflare Workers AI");
  expect(hint).not.toContain("TYPESAFE_API_URL");
  expect(hint).not.toContain("typesafe.example");
}

test.each(INVALID_CASES)("an unsafe %s is rejected without echoing it: %j", (name, url, reason, variable) => {
  const error = failure(() => createEvaluator(variable.model, {}, { [variable.key]: KEY, [name]: url }));
  expect(error.message).toBe(`${name} ${reason}`);
  expect(error._tag).toBe("InvalidApiUrl");
  expectHint(name, error.hint);
  expect(`${error.message} ${error.hint}`).not.toContain(SECRET);
  expect(`${error.message} ${error.hint}`).not.toContain(url.trim());
  expect(() => endpointIdentity(variable.model, { [name]: url })).toThrow(error.message);
});

test.each(INVALID_CASES)("run and its dry run refuse an unsafe %s: %j", async (name, url, reason, variable) => {
  const f = reviewFixture(variable.model);
  for (const command of [["run", "--dry-run"], ["run"]]) {
    const result = await cli(f.directory, [...command, "--config", f.loaded.path, "--json"], {
      [variable.key]: KEY,
      [name]: url,
    });
    expect(result.code).toBe(1);
    const { error } = JSON.parse(result.stdout);
    expect(error).toMatchObject({ _tag: "InvalidApiUrl", message: `${name} ${reason}`, exitCode: 1 });
    expectHint(name, error.hint);
    const output = result.stdout + result.stderr;
    expect(output).not.toContain(SECRET);
    expect(output).not.toContain(url.trim());
    expect(output).not.toContain(KEY);
  }
  expect(existsSync(join(f.store.directory, "run.lock"))).toBe(false);
});

test.each(VALID_CASES)("%s %j is accepted and normalised", (name, url, normalised, variable) => {
  expect(endpointIdentity(variable.model, { [name]: url })).toBe(normalised);
  expect(() => createEvaluator(variable.model, {}, { [variable.key]: KEY, [name]: url })).not.toThrow();
});

test.each([undefined, "", "   ", DEFAULT_ENDPOINT])("%j leaves the default endpoint and its identity alone", (url) => {
  expect(endpointIdentity(MODEL, { TYPESAFE_API_URL: url })).toBeUndefined();
  expect(() => createEvaluator(MODEL, {}, { TYPESAFE_API_KEY: KEY, TYPESAFE_API_URL: url })).not.toThrow();
});

test.each(
  CLEF_VARIABLES.flatMap((variable) => [undefined, "", "   "].map((url) => [variable.name, url, variable] as const)),
)("an unset %s (%j) leaves the model on Cloudflare Workers AI", (name, url, variable) => {
  expect(endpointIdentity(variable.model, { [name]: url })).toBeUndefined();
  expect(() => createEvaluator(variable.model, {}, { [variable.key]: KEY, [name]: url })).toThrow(
    "Set CLOUDFLARE_ACCOUNT_ID",
  );
});

test.each(CLEF_VARIABLES)("only TYPESAFE_API_URL treats its default endpoint as unset, not $name", (variable) => {
  expect(endpointIdentity(variable.model, { [variable.name]: DEFAULT_ENDPOINT })).toBe(DEFAULT_ENDPOINT);
});

test("Clef URLs never apply to TypeSafe models or to the other Clef model", () => {
  const env = { CLEF_API_URL: "http://127.0.0.1:8080/clef", CLEF_FLASH_API_URL: "http://127.0.0.1:8081/flash" };
  const keys = { CLEF_API_KEY: KEY, CLEF_FLASH_API_KEY: KEY };
  expect(endpointIdentity(MODEL, env)).toBeUndefined();
  expect(() => createEvaluator(MODEL, {}, { ...env, ...keys })).toThrow("Set TYPESAFE_API_KEY");
  expect(endpointIdentity("clef", env)).toBe("http://127.0.0.1:8080/clef");
  expect(endpointIdentity("clef-flash", env)).toBe("http://127.0.0.1:8081/flash");
  expect(endpointIdentity("clef-flash", { CLEF_API_URL: env.CLEF_API_URL })).toBeUndefined();
  expect(endpointIdentity("clef", { CLEF_FLASH_API_URL: env.CLEF_FLASH_API_URL })).toBeUndefined();
  expect(() =>
    createEvaluator(
      "clef-flash",
      {},
      { CLEF_API_URL: env.CLEF_API_URL, CLEF_API_KEY: KEY, CLOUDFLARE_ACCOUNT_ID: ACCOUNT },
    ),
  ).toThrow("Set CLOUDFLARE_API_TOKEN");
});

test("a TypeSafe URL never applies to Cloudflare models", () => {
  const env = { TYPESAFE_API_URL: "http://typesafe.example/v1" };
  expect(endpointIdentity("clef", env)).toBeUndefined();
  expect(() => createEvaluator("clef", {}, { ...env, CLOUDFLARE_ACCOUNT_ID: ACCOUNT })).toThrow(
    "Set CLOUDFLARE_API_TOKEN",
  );
});

test.each(CLEF_QUESTION_FINGERPRINTS)(
  "without a Clef URL the %s question fingerprint keeps its original bytes",
  (model, expected) => {
    const variable = model === "clef-flash" ? CLEF_FLASH : CLEF;
    expect(questionFingerprint(LEGACY_QUESTION, model)).toBe(expected);
    expect(questionFingerprint(LEGACY_QUESTION, model, endpointIdentity(model, {}))).toBe(expected);
    const custom = endpointIdentity(model, { [variable.name]: "http://127.0.0.1:8080/v1" });
    expect(custom).toBe("http://127.0.0.1:8080/v1");
    expect(questionFingerprint(LEGACY_QUESTION, model, custom)).not.toBe(expected);
  },
);

test.each(CLEF_REQUEST_IDENTITIES)(
  "without a Clef URL the %s request identity keeps its original bytes",
  async (model, expected) => {
    const variable = model === "clef-flash" ? CLEF_FLASH : CLEF;
    const f = reviewFixture(model);
    const request = async (endpoint?: string) => {
      const plan = await f.plan(endpoint);
      const batch = new RequestBatcher().batches(plan, f.loaded.config)[0];
      const item = batch?.items[0];
      if (!batch || !item) throw new Error("Missing request");
      return { id: batch.id, item };
    };
    const standard = await request(endpointIdentity(model, {}));
    expect(standard.item.questionHash).toBe(questionFingerprint(standard.item.question, model));
    expect(standard.id).toBe(expected);
    expect((await request()).id).toBe(expected);
    const custom = await request(endpointIdentity(model, { [variable.name]: "http://127.0.0.1:8080/v1" }));
    expect(custom.id).not.toBe(expected);
  },
);

test("without a custom endpoint the question and request identities keep their original bytes", async () => {
  expect(questionFingerprint(LEGACY_QUESTION, MODEL)).toBe(LEGACY_QUESTION_FINGERPRINT);
  const f = reviewFixture();
  const plan = await f.plan();
  const batch = new RequestBatcher().batches(plan, f.loaded.config)[0];
  const item = batch?.items[0];
  if (!batch || !item) throw new Error("Missing request");
  expect(item.questionHash).toBe(questionFingerprint(item.question, MODEL));
  expect(batch.id).toBe(
    fingerprint({ model: MODEL, questions: batch.payload.questions, state: contextFingerprint(item.context) }),
  );
});

test("a custom endpoint gets its own question and request identities", async () => {
  const f = reviewFixture();
  const identities = async (endpoint?: string) => {
    const plan = await f.plan(endpoint);
    const batch = new RequestBatcher().batches(plan, f.loaded.config)[0];
    const item = plan.items[0];
    if (!batch || !item) throw new Error("Missing request");
    return { question: item.questionHash, request: batch.id, input: item.inputHash };
  };
  const standard = await identities();
  const custom = await identities("https://llm.example.com/v1/systemone");
  expect(custom.input).toBe(standard.input);
  expect(custom.question).not.toBe(standard.question);
  expect(custom.request).not.toBe(standard.request);
  expect(await identities("https://llm.example.com/v1/systemone")).toEqual(custom);
  const other = await identities("https://other.example.com/v1/systemone");
  expect(other.question).not.toBe(custom.question);
  expect(other.request).not.toBe(custom.request);
});

test("run sends the batch to TYPESAFE_API_URL with the bearer key and keeps its answers apart from the default endpoint", async () => {
  const f = reviewFixture();
  const server = endpointFixture();
  const env = { TYPESAFE_API_KEY: KEY, TYPESAFE_API_URL: server.url };
  expect(await pending(f, { TYPESAFE_API_URL: server.url })).toBe(1);
  const first = await run(f, env);
  expect(first.code).toBe(0);
  expect(server.received).toHaveLength(1);
  expect(server.received[0]).toMatchObject({ path: "/custom/systemone", authorization: `Bearer ${KEY}` });
  expect(server.received[0]?.payload.state.source).toContain("function value()");
  expect(first.stdout + first.stderr).not.toContain(KEY);
  expect(await pending(f, { TYPESAFE_API_URL: server.url })).toBe(0);
  expect(await pending(f)).toBe(1);
  expect((await run(f, env)).code).toBe(0);
  expect(server.received).toHaveLength(1);
});

test("answers saved by the default endpoint are not reused for a custom endpoint", async () => {
  const f = reviewFixture();
  const loaded = loadConfig(f.loaded.path);
  const store = new EvaluationStore(join(loaded.stateDir, "cache"));
  const plan = new ReviewPlanner(store).plan(await new ProjectScanner(createAnalysis()).scan(loaded), loaded.config);
  await new ReviewRunner(store, { evaluate: async (payload) => response(payload) }).run(
    plan,
    new RequestBatcher().batches(plan, loaded.config),
  );
  expect(await pending(f)).toBe(0);
  expect(await pending(f, { TYPESAFE_API_URL: "http://127.0.0.1:9/custom/systemone" })).toBe(1);
});

test.each([
  ["a redirect", () => new Response(null, { status: 302, headers: { location: "/elsewhere" } }), "request failed"],
  [
    "an answer that fails validation",
    (payload: ApiPayload) => Response.json({ ...response(payload), answers: {} }),
    "returned an invalid response",
  ],
])("%s from the custom endpoint is rejected and nothing is saved", async (_name, answer, message) => {
  const f = reviewFixture();
  const server = endpointFixture(answer);
  const env = { TYPESAFE_API_KEY: KEY, TYPESAFE_API_URL: server.url };
  const result = await run(f, env);
  expect(result.code).toBe(1);
  expect(result.stdout + result.stderr).toContain(message);
  expect(server.received).toHaveLength(1);
  expect(server.elsewhere).toEqual([]);
  expect(await pending(f, { TYPESAFE_API_URL: server.url })).toBe(1);
});

test.each(URL_VARIABLES)("an unsafe $name stops run and check before any request leaves", async (variable) => {
  const f = reviewFixture(variable.model);
  const server = endpointFixture();
  const url = server.url.replace("http://", `http://user:${SECRET}@`);
  const result = await run(f, { [variable.key]: KEY, [variable.name]: url });
  expect(result.code).toBe(1);
  const output = result.stdout + result.stderr;
  expect(JSON.parse(result.stdout).error).toMatchObject({
    _tag: "InvalidApiUrl",
    message: `${variable.name} must not contain a username or password`,
  });
  expect(output).not.toContain(SECRET);
  expect(output).not.toContain(KEY);
  expect(server.received).toHaveLength(0);
  expect(existsSync(join(f.store.directory, "run.lock"))).toBe(false);
  const check = await cli(f.directory, ["run", "--dry-run", "--config", f.loaded.path], { [variable.name]: url });
  expect(check.code).toBe(1);
  expect(check.stdout + check.stderr).toContain(`${variable.name} must not contain a username or password`);
  expect(server.received).toHaveLength(0);
});

test("the benchmark keeps responses from a custom endpoint apart from the default endpoint", async () => {
  const output = mkdtempSync(join(tmpdir(), "argus-benchmark-"));
  const server = endpointFixture();
  try {
    const benchmark = async (live: boolean, env: Record<string, string>) => {
      const { stdout, stderr, code } = await runCommand(
        ["bun", BENCHMARK, "--output", output, ...(live ? ["--live"] : [])],
        { env },
      );
      expect({ code, stderr }).toEqual({ code: 0, stderr: "" });
      return JSON.parse(stdout).evaluated as number;
    };
    const custom = { TYPESAFE_API_KEY: KEY, TYPESAFE_API_URL: server.url };
    expect(await benchmark(true, custom)).toBe(CASES.length);
    expect(server.received).toHaveLength(CASES.length);
    expect(await benchmark(false, { TYPESAFE_API_URL: server.url })).toBe(CASES.length);
    expect(await benchmark(false, {})).toBe(0);
    expect(readdirSync(join(output, "responses"))).toHaveLength(CASES.length);
  } finally {
    rmSync(output, { recursive: true, force: true });
  }
});
