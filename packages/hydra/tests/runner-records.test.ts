import { afterEach, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Exit } from "@r5n/cli-core";
import type { Subprocess } from "bun";
import { loadConfig } from "../src/config/load";
import { updateRunnerRecords } from "../src/runner-records";
import type { HydraConfig, RunnerEntry } from "../src/types";

const SOURCE = join(import.meta.dir, "../src");
const CONFIG_LOCK = "config.json.lock";
const RECORDS_LOCK = "runner-records.lock";
const LOCK_SUFFIX = ".lock";
const GUARD_MARK = ".break-";
const LONG_AGO = new Date(0);
const GUARD_AGE_MS = 6000;
const RELEASE_AFTER_MS = 200;
const REACH_TIMEOUT_MS = 15_000;
const POLL_MS = 10;
const directories: string[] = [];
const started: Subprocess[] = [];

const imports = `
import { writeFileSync } from "node:fs";
import { loadConfig } from ${JSON.stringify(join(SOURCE, "config/load.ts"))};
import { recordRunner, updateRunnerRecords } from ${JSON.stringify(join(SOURCE, "runner-records.ts"))};
const [home = "", argument = ""] = process.argv.slice(2);
`;

const HOLDER = `${imports}
await updateRunnerRecords(loadConfig(home), () => {
  writeFileSync(argument, "");
  while (true) Bun.sleepSync(50);
});
`;

const BREAKER = `${imports}
import fs from "node:fs";
const rmSync = fs.rmSync;
fs.rmSync = (target, options) => {
  if (String(target) === home + "/${RECORDS_LOCK}") {
    writeFileSync(argument, "");
    while (true) Bun.sleepSync(50);
  }
  rmSync(target, options);
};
await updateRunnerRecords(loadConfig(home), (current) => current);
`;

const RECORDER = `${imports}
await recordRunner(loadConfig(home), {
  createdAt: "2026-01-01T00:00:00.000Z",
  directory: home + "/runners/" + argument,
  id: argument,
  name: argument,
  profile: "default",
  provider: "github",
  url: "https://github.com/acme/widgets",
});
`;

afterEach(() => {
  for (const child of started.splice(0)) child.kill("SIGKILL");
  for (const directory of directories.splice(0)) rmSync(directory, { force: true, recursive: true });
});

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "hydra-records-"));
  directories.push(root);
  const home = join(root, "home");
  const holder = join(root, "holder.ts");
  const breaker = join(root, "breaker.ts");
  const recorder = join(root, "recorder.ts");
  writeFileSync(holder, HOLDER);
  writeFileSync(breaker, BREAKER);
  writeFileSync(recorder, RECORDER);
  mkdirSync(home);
  return { breaker, holder, home, recorder, root };
}

function entry(home: string, id: string): RunnerEntry {
  return {
    createdAt: "2026-01-01T00:00:00.000Z",
    directory: join(home, "runners", id),
    id,
    name: id,
    profile: "default",
    provider: "github",
    url: "https://github.com/acme/widgets",
  };
}

function recordLocks(home: string): string[] {
  return readdirSync(home)
    .filter((name) => name.endsWith(LOCK_SUFFIX) && name !== CONFIG_LOCK)
    .map((name) => join(home, name));
}

function recordIds(home: string): string[] {
  const config = JSON.parse(readFileSync(join(home, "config.json"), "utf8")) as HydraConfig;
  return (config.runners ?? []).map((runner) => runner.id).sort();
}

function spawn(script: string, args: readonly string[]): Subprocess {
  const child = Bun.spawn([process.execPath, script, ...args], { stderr: "inherit" });
  started.push(child);
  return child;
}

async function holdLock(holder: string, home: string, root: string): Promise<Subprocess> {
  const marker = join(root, "holding");
  const child = spawn(holder, [home, marker]);
  await waitFor(marker);
  return child;
}

async function waitFor(marker: string): Promise<void> {
  const deadline = Date.now() + REACH_TIMEOUT_MS;
  while (!existsSync(marker) && Date.now() < deadline) await Bun.sleep(POLL_MS);
  expect(existsSync(marker)).toBe(true);
}

async function killHolder(holder: string, home: string, root: string): Promise<void> {
  const crashed = await holdLock(holder, home, root);
  crashed.kill("SIGKILL");
  await crashed.exited;
  for (const lock of recordLocks(home)) utimesSync(lock, LONG_AGO, LONG_AGO);
}

test("a command whose lock was taken over leaves the new holder's lock in place", async () => {
  const { home } = fixture();
  const taken: string[] = [];

  await updateRunnerRecords(loadConfig(home), (current) => {
    for (const lock of recordLocks(home)) {
      rmSync(lock, { force: true, recursive: true });
      writeFileSync(lock, "another command");
      taken.push(lock);
    }
    return [...current, entry(home, "first")];
  });

  expect(taken).toHaveLength(1);
  expect(taken.map((lock) => readFileSync(lock, "utf8"))).toEqual(["another command"]);
});

test("two commands keep both records after a command died holding the lock", async () => {
  const { holder, home, recorder, root } = fixture();
  await killHolder(holder, home, root);

  const commands = [spawn(recorder, [home, "first"]), spawn(recorder, [home, "second"])];

  expect(await Promise.all(commands.map((command) => command.exited))).toEqual([0, 0]);
  expect(recordIds(home)).toEqual(["first", "second"]);
  expect(recordLocks(home)).toEqual([]);
});

test("a command fails with ConfigLocked while another command holds the lock", async () => {
  const { holder, home, root } = fixture();
  await holdLock(holder, home, root);

  const failure = await updateRunnerRecords(loadConfig(home), (current) => current).then(
    () => null,
    (error: unknown) => error,
  );

  expect(failure).toBeInstanceOf(Exit);
  expect(failure instanceof Exit ? failure._tag : null).toBe("ConfigLocked");
});

test("a command passes the guard of a command killed while it took over an abandoned lock", async () => {
  const { breaker, holder, home, root } = fixture();
  await killHolder(holder, home, root);
  const marker = join(root, "breaking");
  const killed = spawn(breaker, [home, marker]);
  await waitFor(marker);
  killed.kill("SIGKILL");
  await killed.exited;
  const guards = readdirSync(home).filter((name) => name.includes(GUARD_MARK));
  expect(guards).toHaveLength(1);
  const killedAt = new Date(Date.now() - GUARD_AGE_MS);
  for (const guard of guards) utimesSync(join(home, guard), killedAt, killedAt);

  const records = await updateRunnerRecords(loadConfig(home), (current) => [...current, entry(home, "first")]);

  expect(records.map((record) => record.id)).toEqual(["first"]);
  expect(readdirSync(home).filter((name) => name.includes(GUARD_MARK) || name === RECORDS_LOCK)).toEqual([]);
});

test("a command waiting for the lock keeps the event loop running", async () => {
  const { home } = fixture();
  const lock = join(home, RECORDS_LOCK);
  writeFileSync(lock, "another command");
  const released = setTimeout(() => rmSync(lock, { force: true }), RELEASE_AFTER_MS);

  const records = await updateRunnerRecords(loadConfig(home), (current) => [...current, entry(home, "first")]).finally(
    () => clearTimeout(released),
  );

  expect(records.map((record) => record.id)).toEqual(["first"]);
});
