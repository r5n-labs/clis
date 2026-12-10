import { afterEach, expect, test } from "bun:test";
import { mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join, resolve } from "node:path";
import { initRepository } from "@r5n/cli-core/testing";
import { writeJson } from "../../src/storage/EvaluationStore";
import { cli, fixture } from "../helpers";

const REPOSITORY_ROOT = resolve(import.meta.dir, "../../../..");
const DRY_RUN_PLAN = "bun argus run --dry-run --base <rev>";
const RETIRED_WORDS = [/\bargus check\b/, /\bargus verify\b/, /\bpreset add\b/, /\bpreset upgrade\b/];
const SMALL_REQUEST_BYTES = 4096;
const BLOCKING_SOURCE_BYTES = 8192;

const servers: ReturnType<typeof Bun.serve>[] = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.stop(true)));
});

function project() {
  const f = fixture();
  f.write("example.gd", "func value():\n    return 1\n");
  writeJson(f.loaded.path, f.loaded.config);
  return f;
}

function stateFiles(directory: string): string[] {
  return readdirSync(directory, { recursive: true, encoding: "utf8" }).sort();
}

function recordingEndpoint() {
  const received: string[] = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      received.push(request.url);
      return new Response("unexpected", { status: 500 });
    },
  });
  servers.push(server);
  return { url: `http://127.0.0.1:${server.port}/v1/review`, received };
}

test("the dry run prints the report index with skipped files and no run report fields", async () => {
  const f = project();
  const result = await cli(f.loaded.root, ["run", "--dry-run", "--config", f.loaded.path, "--json"]);
  expect(result.code).toBe(0);
  const document = JSON.parse(result.stdout);
  expect(document).toMatchObject({ model: "jev-1.13.0", skipped: [] });
  expect(document.summary).toMatchObject({ files: 1, targets: 1, pending: 1, checked: 0 });
  expect(document.results.map((item: { path: string; status: string }) => [item.path, item.status])).toEqual([
    ["example.gd", "pending"],
  ]);
  expect(document).not.toHaveProperty("reportPath");
  expect(document).not.toHaveProperty("prunedReports");
});

test("the dry run needs no credentials, sends no request and writes nothing under the state directory", async () => {
  const f = project();
  const server = recordingEndpoint();
  const before = stateFiles(f.loaded.stateDir);
  const result = await cli(f.loaded.root, ["run", "--dry-run", "--config", f.loaded.path, "--json"], {
    TYPESAFE_API_URL: server.url,
  });
  expect(result.code).toBe(0);
  expect(JSON.parse(result.stdout).summary.pending).toBe(1);
  expect(server.received).toEqual([]);
  expect(stateFiles(f.loaded.stateDir)).toEqual(before);
  expect(before).toEqual(["config.json"]);
});

test("the dry run succeeds while a live process holds the run lock and leaves the lock alone", async () => {
  const f = project();
  const cache = join(f.loaded.stateDir, "cache");
  mkdirSync(cache, { recursive: true });
  const lock = join(cache, "run.lock");
  const contents = JSON.stringify({ pid: process.pid, host: hostname(), token: "live" });
  writeFileSync(lock, contents);
  const result = await cli(f.loaded.root, ["run", "--dry-run", "--config", f.loaded.path, "--json"]);
  expect(result.code).toBe(0);
  expect(JSON.parse(result.stdout).summary.pending).toBe(1);
  expect(readFileSync(lock, "utf8")).toBe(contents);
  expect(stateFiles(cache)).toEqual(["run.lock"]);
  const locked = await cli(f.loaded.root, ["run", "--config", f.loaded.path]);
  expect(locked.code).toBe(1);
  expect(locked.stderr).toContain("Argus cache is locked");
});

test("a blocked check makes the dry run exit 1 after exactly one document", async () => {
  const f = fixture();
  f.loaded.config.maxRequestBytes = SMALL_REQUEST_BYTES;
  f.write("large.gd", `func large():\n    return "${"x".repeat(BLOCKING_SOURCE_BYTES)}"\n`);
  writeJson(f.loaded.path, f.loaded.config);
  const result = await cli(f.loaded.root, ["run", "--dry-run", "--config", f.loaded.path, "--json"]);
  expect(result.code).toBe(1);
  const document = JSON.parse(result.stdout);
  expect(document.summary.blocked).toBeGreaterThan(0);
  expect(document).not.toHaveProperty("error");
});

test("init hands over the dry run, with --base HEAD when the config has change questions", async () => {
  const f = fixture();
  f.write("value.ts", "export function value() { return 1; }");
  const plain = join(f.directory, "plain", "config.json");
  const created = await cli(f.loaded.root, ["init", "--config", plain, "--json"]);
  expect(created.code).toBe(0);
  expect(JSON.parse(created.stdout).next).toBe(`argus run --dry-run --config ${plain}`);
  initRepository(f.loaded.root, { commit: "fixture" });
  const changes = join(f.directory, "changes", "config.json");
  const all = await cli(f.loaded.root, ["init", "--config", changes, "--preset", "all", "--json"]);
  expect(all.code).toBe(0);
  expect(JSON.parse(all.stdout).next).toBe(`argus run --dry-run --config ${changes} --base HEAD`);
});

test.each(["AGENTS.md", "tools/AGENTS.md"])("%s names the dry run as argus's offline plan command", (path) => {
  const guide = readFileSync(join(REPOSITORY_ROOT, path), "utf8");
  expect(guide).toContain(`\`${DRY_RUN_PLAN}\``);
  for (const word of RETIRED_WORDS) expect(guide).not.toMatch(word);
});

test("the dry run text lists pending checks without a run report", async () => {
  const f = project();
  unlinkSync(join(f.loaded.root, "example.gd"));
  f.write("other.gd", "func other():\n    return 2\n");
  const result = await cli(f.loaded.root, ["run", "--dry-run", "--config", f.loaded.path]);
  expect(result.code).toBe(0);
  expect(result.stdout).toContain("1 files · 1 targets · 1 checks");
  expect(result.stdout).toContain("1 pending");
  expect(result.stdout).not.toContain("Report:");
});
