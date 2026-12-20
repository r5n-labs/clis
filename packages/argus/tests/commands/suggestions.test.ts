import { expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { createAnalysis } from "../../src/composition/analysis";
import { loadConfig } from "../../src/config/loader";
import { ProjectScanner } from "../../src/services/ProjectScanner";
import { RequestBatcher } from "../../src/services/RequestBatcher";
import { ReviewPlanner } from "../../src/services/ReviewPlanner";
import { ReviewRunner } from "../../src/services/ReviewRunner";
import { EvaluationStore, writeJson } from "../../src/storage/EvaluationStore";
import { ReviewSnapshotStore } from "../../src/verification/ReviewSnapshotStore";
import { parseSubmission } from "../../src/verification/submission";
import { choiceQuestion, cli, fixture, response } from "../helpers";

type Suggestion = { command: string; reason: string };

const MAX_SUGGESTIONS = 3;
const EXECUTABLE_MODE = 0o755;
const FINISHED_PID = 2 ** 22 + 1;
const CREDENTIAL_VALUE = "suggestion-fixture-secret";
const INVALID_URL = "ftp://user:hidden-password@example.invalid/v1";
const SNAPSHOT_COMMANDS = /^argus report (list|export|verify)\b/;

function project(changes = false) {
  const f = fixture(changes ? "all" : "naming");
  const root = realpathSync(f.loaded.root);
  const stateDir = join(root, ".argus");
  const path = join(stateDir, "config.json");
  const config = {
    ...f.loaded.config,
    root: "..",
    questions: {
      ...f.loaded.config.questions,
      methods: [
        choiceQuestion(
          "contract",
          "target",
          "Does it keep its contract?",
          { problem: "Candidate", okay: "Clear" },
          { flag: ["problem"] },
        ),
      ],
      changes: changes ? f.loaded.config.questions.changes : [],
    },
  };
  f.write("example.gd", "func first():\n    return 1\n");
  writeJson(path, config);
  return { directory: f.directory, root, stateDir, path };
}

async function suggestions(cwd: string, env: Record<string, string | undefined> = {}) {
  const json = await cli(cwd, ["--help", "--json"], env);
  expect(json.code).toBe(0);
  const list = JSON.parse(json.stdout).suggestions as Suggestion[];
  expect(list.length).toBeLessThanOrEqual(MAX_SUGGESTIONS);
  const text = await cli(cwd, ["--help"], env);
  expect(text.code).toBe(0);
  const section = text.stdout.includes("Suggested:")
    ? text.stdout.slice(text.stdout.indexOf("Suggested:"), text.stdout.indexOf("Usage:"))
    : "";
  for (const { command } of list) expect(section).toContain(command);
  if (!list.length) expect(section).toBe("");
  return list;
}

function commands(list: Suggestion[]): string[] {
  return list.map((entry) => entry.command);
}

async function evaluated(changes = false) {
  const f = project(changes);
  const loaded = loadConfig(f.path);
  const store = new EvaluationStore(join(loaded.stateDir, "cache"));
  const plan = new ReviewPlanner(store).plan(await new ProjectScanner(createAnalysis()).scan(loaded), loaded.config);
  await new ReviewRunner(store, { evaluate: async (payload) => response(payload, "problem") }).run(
    plan,
    new RequestBatcher().batches(plan, loaded.config),
  );
  return f;
}

async function snapshotted() {
  const f = await evaluated();
  expect((await cli(f.root, ["report", "create"])).code).toBe(0);
  return { ...f, snapshots: new ReviewSnapshotStore(loadConfig(f.path)) };
}

function writeLock(f: { stateDir: string }, pid: number) {
  mkdirSync(join(f.stateDir, "cache"), { recursive: true });
  writeFileSync(join(f.stateDir, "cache", "run.lock"), JSON.stringify({ pid, host: hostname(), token: "t" }));
}

test("a directory without a config suggests argus init", async () => {
  const f = fixture();
  expect(commands(await suggestions(f.loaded.root))).toEqual(["argus init"]);
});

test("a config that cannot be loaded suggests nothing", async () => {
  const f = fixture();
  mkdirSync(join(f.loaded.root, ".argus"));
  writeFileSync(join(f.loaded.root, ".argus", "config.json"), "{ not json");
  expect(await suggestions(f.loaded.root)).toEqual([]);
});

test("a config without cached answers suggests the dry run, with --base HEAD for change questions", async () => {
  const plain = project();
  const first = await suggestions(plain.root);
  expect(commands(first)[0]).toBe("argus run --dry-run");
  expect(first[0]?.reason).toContain("TYPESAFE_API_KEY");
  const changes = project(true);
  expect(commands(await suggestions(changes.root))[0]).toBe("argus run --dry-run --base HEAD");
});

test("a live lock suggests only the dry run before a snapshot exists and report list after", async () => {
  const f = project();
  writeLock(f, process.pid);
  expect(commands(await suggestions(f.root))).toEqual(["argus run --dry-run"]);
  const s = await snapshotted();
  writeLock(s, process.pid);
  expect(commands(await suggestions(s.root))).toEqual(["argus report list"]);
});

test("evaluation journals or a stale lock suggest argus run", async () => {
  const f = await evaluated();
  writeLock(f, FINISHED_PID);
  expect(commands(await suggestions(f.root))[0]).toBe("argus run");
  const journals = await evaluated();
  mkdirSync(join(journals.stateDir, "cache", "pending"), { recursive: true });
  writeFileSync(join(journals.stateDir, "cache", "pending", "journal.json"), "{}");
  expect(commands(await suggestions(journals.root))[0]).toBe("argus run");
});

test("a stale lock that a kept reclaim file blocks suggests no run and names the file, a dead one still suggests run", async () => {
  const f = await snapshotted();
  writeLock(f, FINISHED_PID);
  const guard = join(f.stateDir, "cache", "run.lock.reclaim");
  writeFileSync(guard, JSON.stringify({ pid: process.pid, host: hostname(), token: "live" }));
  const blocked = await suggestions(f.root);
  expect(commands(blocked)).toEqual(["argus report list"]);
  expect(blocked[0]?.reason).toContain("cache/run.lock.reclaim");
  writeFileSync(guard, "");
  expect(commands(await suggestions(f.root))).toEqual(["argus report list"]);
  writeFileSync(guard, JSON.stringify({ pid: FINISHED_PID, host: hostname(), token: "dead" }));
  expect(commands(await suggestions(f.root))[0]).toBe("argus run");
});

test("a stale lock whose reclaim file and that file's own reclaim file are both dead suggests no run", async () => {
  const f = await snapshotted();
  writeLock(f, FINISHED_PID);
  const guard = join(f.stateDir, "cache", "run.lock.reclaim");
  const dead = JSON.stringify({ pid: FINISHED_PID, host: hostname(), token: "dead" });
  writeFileSync(guard, dead);
  expect(commands(await suggestions(f.root))[0]).toBe("argus run");
  writeFileSync(`${guard}.reclaim`, dead);
  const blocked = await suggestions(f.root);
  expect(commands(blocked)).toEqual(["argus report list"]);
  expect(blocked[0]?.reason).toContain("cache/run.lock.reclaim");
});

test("pending or blocked checks in the newest run report suggest run or a larger request limit", async () => {
  const f = await evaluated();
  const reports = join(f.stateDir, "reports");
  mkdirSync(reports, { recursive: true });
  writeJson(join(reports, "2026-01-01T00-00-00.000Z.json"), { summary: { pending: 0, blocked: 0 } });
  writeJson(join(reports, "2026-01-02T00-00-00.000Z.json"), { summary: { pending: 2, blocked: 0 } });
  expect(commands(await suggestions(f.root))).toContain("argus run");
  writeJson(join(reports, "2026-01-03T00-00-00.000Z.json"), { summary: { pending: 0, blocked: 1 } });
  const blocked = commands(await suggestions(f.root));
  expect(blocked).toContain("argus config set maxRequestBytes <n>");
  expect(blocked).not.toContain("argus run");
});

test("cached answers without a snapshot suggest report create and nothing that reads a snapshot", async () => {
  const f = await evaluated();
  const list = commands(await suggestions(f.root));
  expect(list).toEqual(["argus report create"]);
  for (const command of list) expect(command).not.toMatch(SNAPSHOT_COMMANDS);
});

test("open candidates suggest report export 1 and a filled template suggests report verify", async () => {
  const f = await snapshotted();
  expect(commands(await suggestions(f.root))).toEqual(["argus report export 1"]);
  const report = f.snapshots.read();
  const path = f.snapshots.saveTemplate(report);
  const template = parseSubmission(JSON.parse(readFileSync(path, "utf8")));
  const [entry] = template.verdicts;
  if (!entry) throw new Error("Missing verdict");
  entry.verdict = "confirmed";
  entry.rationale = "It returns a constant.";
  writeFileSync(path, JSON.stringify(template));
  expect(commands(await suggestions(f.root))).toEqual([`argus report verify ${path}`, "argus report export 1"]);
});

test("credentials and endpoints are named by variable only", async () => {
  const f = project();
  const missing = await suggestions(f.root);
  expect(missing[0]?.reason).toContain("TYPESAFE_API_KEY");
  const present = await suggestions(f.root, { TYPESAFE_API_KEY: CREDENTIAL_VALUE });
  expect(present[0]?.reason).not.toContain("TYPESAFE_API_KEY");
  const invalid = await cli(f.root, ["--help", "--json"], { TYPESAFE_API_URL: INVALID_URL });
  const list = JSON.parse(invalid.stdout).suggestions as Suggestion[];
  expect(list[0]?.reason).toBe("Fix or unset TYPESAFE_API_URL");
  const text = await cli(f.root, ["--help"], { TYPESAFE_API_URL: INVALID_URL, TYPESAFE_API_KEY: CREDENTIAL_VALUE });
  for (const output of [invalid.stdout, invalid.stderr, text.stdout, text.stderr]) {
    expect(output).not.toContain("hidden-password");
    expect(output).not.toContain(CREDENTIAL_VALUE);
  }
});

test("two runs on the same state print identical help and never start git", async () => {
  const f = await snapshotted();
  const shims = join(f.directory, "shims");
  const marker = join(f.directory, "git-started");
  mkdirSync(shims);
  writeFileSync(join(shims, "git"), `#!/bin/sh\ntouch '${marker}'\nexit 1\n`);
  chmodSync(join(shims, "git"), EXECUTABLE_MODE);
  const env = { PATH: `${shims}:${process.env.PATH ?? ""}` };
  const first = await cli(f.root, ["--help"], env);
  const second = await cli(f.root, ["--help"], env);
  expect(first.code).toBe(0);
  expect(second.stdout).toBe(first.stdout);
  const json = await cli(f.root, ["--help", "--json"], env);
  expect((await cli(f.root, ["--help", "--json"], env)).stdout).toBe(json.stdout);
  expect(existsSync(marker)).toBe(false);
});
