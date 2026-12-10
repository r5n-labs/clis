import { afterEach, expect, test } from "bun:test";
import type { ApiPayload } from "../../src/domain/review-plan";
import { writeJson } from "../../src/storage/EvaluationStore";
import { cli, fixture, response } from "../helpers";

const KEY = "fixture-key";
const USAGE_EXIT_CODE = 2;

type Result = { path: string; reviewId: string; inputHash: string; questionHash: string; status: string };
type Index = { summary: { questions: number; checked: number; pending: number }; results: Result[] };

const servers: ReturnType<typeof Bun.serve>[] = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.stop(true)));
});

function endpoint() {
  const paths: string[] = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const payload = (await request.json()) as ApiPayload;
      paths.push(payload.state.path);
      return Response.json(response(payload));
    },
  });
  servers.push(server);
  return { paths, url: `http://127.0.0.1:${server.port}/v1/systemone` };
}

function project() {
  const f = fixture();
  f.write("src/alpha.ts", "export function alpha() { return 1; }");
  f.write("src/beta.ts", "export function beta() { return 2; }");
  f.write("lib/odd[1].ts", "export function odd() { return 3; }");
  writeJson(f.loaded.path, f.loaded.config);
  return f;
}

async function index(f: ReturnType<typeof fixture>, extra: string[] = [], env: Record<string, string> = {}) {
  const result = await cli(f.directory, ["run", "--dry-run", "--config", f.loaded.path, "--json", ...extra], env);
  expect(result.code).toBe(0);
  return JSON.parse(result.stdout) as Index;
}

function paths(document: Index): string[] {
  return document.results.map((result) => result.path).sort();
}

test("check --only plans the matching files and keeps every identity of the full plan", async () => {
  const f = project();
  const full = await index(f);
  const only = await index(f, ["--only", "src/**"]);

  expect(paths(full)).toEqual(["lib/odd[1].ts", "src/alpha.ts", "src/beta.ts"]);
  expect(paths(only)).toEqual(["src/alpha.ts", "src/beta.ts"]);
  expect(only.summary.questions).toBe(2);
  for (const result of only.results) {
    expect(full.results.find((candidate) => candidate.path === result.path)).toEqual(result);
  }
});

test("--only takes several globs on separate lines, and a backslash makes a glob character literal", async () => {
  const f = project();

  expect(paths(await index(f, ["--only", "src/alpha.ts\nlib/**"]))).toEqual(["lib/odd[1].ts", "src/alpha.ts"]);
  expect(paths(await index(f, ["--only", "lib/odd\\[1\\].ts"]))).toEqual(["lib/odd[1].ts"]);
  expect(paths(await index(f, ["--only", "lib/odd[1].ts"]))).toEqual([]);
});

test("run --only spends --limit on the matching files, and its answers serve the full plan afterwards", async () => {
  const f = project();
  const server = endpoint();
  const env = { TYPESAFE_API_KEY: KEY, TYPESAFE_API_URL: server.url };

  const ran = await cli(
    f.directory,
    ["run", "--config", f.loaded.path, "--only", "src/beta.ts", "--limit", "1", "--retries", "0", "--json"],
    env,
  );

  expect(ran.code).toBe(0);
  expect(server.paths).toEqual(["src/beta.ts"]);
  const after = await index(f, [], { TYPESAFE_API_URL: server.url });
  expect(after.summary).toMatchObject({ checked: 1, pending: 2 });
  expect(after.results.find((result) => result.status === "checked")?.path).toBe("src/beta.ts");
});

test("without --only the same --limit is spent in plan order, whatever the caller changed", async () => {
  const f = project();
  const server = endpoint();

  const ran = await cli(f.directory, ["run", "--config", f.loaded.path, "--limit", "1", "--retries", "0", "--json"], {
    TYPESAFE_API_KEY: KEY,
    TYPESAFE_API_URL: server.url,
  });

  expect(ran.code).toBe(0);
  expect(server.paths).toEqual(["lib/odd[1].ts"]);
});

test("report create --only saves a snapshot of the matching files", async () => {
  const f = project();

  const created = await cli(f.directory, [
    "report",
    "create",
    "--config",
    f.loaded.path,
    "--only",
    "src/alpha.ts",
    "--json",
  ]);

  expect(created.code).toBe(0);
  expect(paths(JSON.parse(created.stdout) as Index)).toEqual(["src/alpha.ts"]);
});

test("--only without a glob is a usage error before any work starts", async () => {
  const f = project();
  const server = endpoint();

  for (const value of ["", "\n", "  "]) {
    const result = await cli(f.directory, ["run", "--config", f.loaded.path, "--only", value, "--json"], {
      TYPESAFE_API_KEY: KEY,
      TYPESAFE_API_URL: server.url,
    });
    expect(result.code).toBe(USAGE_EXIT_CODE);
  }
  expect(server.paths).toEqual([]);
});
