import { expect, spyOn, test } from "bun:test";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createArgusCli } from "../../src/argus-cli";
import type { ApiPayload } from "../../src/domain/review-plan";
import { RequestBatcher } from "../../src/services/RequestBatcher";
import { writeJson } from "../../src/storage/EvaluationStore";
import { cli, fixture, response } from "../helpers";

const METHOD_SOURCE = "func confidential_total():\n    return 42\n";

type Answer = (payload: ApiPayload, index: number) => ReturnType<typeof response>;

function insufficient(payload: ApiPayload) {
  const result = response(payload);
  for (const answer of Object.values(result.answers)) {
    answer.choice = "insufficient_context";
    for (const key of Object.keys(answer.probabilities)) answer.probabilities[key] = key === answer.choice ? 1 : 0;
  }
  return result;
}

async function runInProcess(f: ReturnType<typeof fixture>, args: string[] = [], answer: Answer = response) {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.TYPESAFE_API_KEY;
  const batches = spyOn(RequestBatcher.prototype, "batches");
  const log = spyOn(console, "log").mockImplementation(() => {});
  const error = spyOn(console, "error").mockImplementation(() => {});
  const stdout = spyOn(process.stdout, "write").mockImplementation(() => true);
  const payloads: ApiPayload[] = [];
  globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
    const payload = JSON.parse(String(init?.body)) as ApiPayload;
    payloads.push(payload);
    return Response.json(answer(payload, payloads.length - 1));
  }) as typeof fetch;
  process.env.TYPESAFE_API_KEY = "fixture-key";
  try {
    const code = await createArgusCli(join(f.directory, "cli-state.json")).run([
      "run",
      "--config",
      f.loaded.path,
      ...args,
    ]);
    return { code, batchPasses: batches.mock.calls.length, payloads, stderr: error.mock.calls.flat().join("\n") };
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.TYPESAFE_API_KEY;
    else process.env.TYPESAFE_API_KEY = originalKey;
    batches.mockRestore();
    log.mockRestore();
    error.mockRestore();
    stdout.mockRestore();
  }
}

function followUpFixture() {
  const f = fixture();
  f.write("owner.gd", "func answer():\n    return Counter.value()\n");
  f.write("counter.gd", "class_name Counter\nstatic func value():\n    return 42\n");
  f.loaded.config.questions.methods = f.loaded.config.questions.methods.map((q) => ({ ...q, include: ["owner.gd"] }));
  writeJson(f.loaded.path, f.loaded.config);
  return f;
}

function receipts(f: ReturnType<typeof fixture>) {
  const directory = join(f.store.directory, "requests");
  return readdirSync(directory).map((name) => readFileSync(join(directory, name), "utf8"));
}

test("run batches pending requests once per plan state instead of recomputing them for every step", async () => {
  const f = fixture();
  f.write("example.gd", METHOD_SOURCE);
  writeJson(f.loaded.path, f.loaded.config);
  const first = await runInProcess(f);
  expect(first.code).toBe(0);
  expect(first.payloads).toHaveLength(1);
  expect(first.batchPasses).toBe(2);
  const cached = await runInProcess(f);
  expect(cached.code).toBe(0);
  expect(cached.payloads).toHaveLength(0);
  expect(cached.batchPasses).toBe(1);
});

test("an expanded follow-up adds exactly one batching pass for the refreshed plan", async () => {
  const f = followUpFixture();
  const result = await runInProcess(f, [], (payload, index) => (index ? response(payload) : insufficient(payload)));
  expect(result.code).toBe(0);
  expect(result.payloads).toHaveLength(2);
  expect(result.payloads[1]?.state.related.length).toBeGreaterThan(0);
  expect(result.batchPasses).toBe(3);
});

test("saved requests keep a receipt with usage and timings but drop the source-bearing payload", async () => {
  const f = fixture();
  f.write("example.gd", METHOD_SOURCE);
  writeJson(f.loaded.path, f.loaded.config);
  expect((await runInProcess(f)).code).toBe(0);
  const [text] = receipts(f);
  if (!text) throw new Error("Missing request receipt");
  expect(text).not.toContain("confidential_total");
  const receipt = JSON.parse(text);
  expect(receipt).toMatchObject({
    status: "saved",
    questions: 1,
    recovered: false,
    usage: { input_tokens: 100, output_tokens: 10 },
  });
  expect(receipt.requestId).toMatch(/^[a-f0-9]{64}$/);
  expect(receipt.model).toBeString();
  expect(receipt.durationMs).toBeGreaterThanOrEqual(0);
  expect(Date.parse(receipt.savedAt)).toBeGreaterThanOrEqual(Date.parse(receipt.startedAt));
  expect(receipt.payload).toBeUndefined();
  expect(receipt.response).toBeUndefined();
});

test("keepRequestPayloads opts in to keeping the request payload and raw response in the receipt", async () => {
  const f = fixture();
  f.write("example.gd", METHOD_SOURCE);
  writeJson(f.loaded.path, { ...f.loaded.config, keepRequestPayloads: true });
  const result = await runInProcess(f);
  expect(result.code).toBe(0);
  const [text] = receipts(f);
  const receipt = JSON.parse(text ?? "{}");
  expect(receipt.status).toBe("saved");
  expect(receipt.payload.state.source).toContain("confidential_total");
  expect(receipt.payload.questions).toEqual(result.payloads[0]?.questions);
  expect(receipt.response.usage).toEqual({ input_tokens: 100, output_tokens: 10 });
});

test("run saves a compact index-only report and prunes the oldest run reports beyond keepRunReports", async () => {
  const f = fixture();
  f.write("example.gd", METHOD_SOURCE);
  writeJson(f.loaded.path, { ...f.loaded.config, keepRunReports: 2 });
  const reports = join(f.loaded.stateDir, "reports");
  mkdirSync(reports, { recursive: true });
  const older = ["2020-01-01T00-00-00.000Z.json", "2020-01-02T00-00-00.000Z.json", "2020-01-03T00-00-00.000Z.json"];
  for (const name of older) writeFileSync(join(reports, name), "{}");
  writeFileSync(join(reports, "2020-01-01T00-00-00.000Z.html"), "<html></html>");
  writeFileSync(join(reports, "notes.json"), "{}");
  const run = await runInProcess(f, ["--json"]);
  expect(run.code).toBe(0);
  expect(run.stderr).toContain("Pruned 2 old run reports (keepRunReports: 2)");
  const remaining = readdirSync(reports).sort();
  const saved = remaining.find((name) => name.endsWith(".json") && !older.includes(name) && name !== "notes.json");
  if (!saved) throw new Error("Missing saved run report");
  expect(remaining).toEqual(
    ["2020-01-01T00-00-00.000Z.html", "2020-01-03T00-00-00.000Z.json", "notes.json", saved].sort(),
  );
  const text = readFileSync(join(reports, saved), "utf8");
  expect(text.trimEnd()).not.toContain("\n");
  expect(text).not.toContain("return 42");
  const document = JSON.parse(text);
  expect(document.summary).toMatchObject({ checked: 1, pending: 0 });
  expect(document.results).toHaveLength(1);
  expect(document.contexts).toBeUndefined();
  expect(document.questions).toBeUndefined();
});

test("run --json reports the saved report path and the number of pruned reports", async () => {
  const f = fixture();
  writeJson(f.loaded.path, { ...f.loaded.config, keepRunReports: 1 });
  const first = await cli(f.loaded.root, ["run", "--config", f.loaded.path, "--json"]);
  expect(first.code).toBe(0);
  expect(JSON.parse(first.stdout)).toMatchObject({ prunedReports: 0 });
  const second = await cli(f.loaded.root, ["run", "--config", f.loaded.path, "--json"]);
  expect(second.code).toBe(0);
  const document = JSON.parse(second.stdout);
  expect(document.prunedReports).toBe(1);
  expect(second.stderr).toContain("Pruned 1 old run report (keepRunReports: 1)");
  expect(readdirSync(join(f.loaded.stateDir, "reports"))).toEqual([document.reportPath.split("/").pop()]);
});
