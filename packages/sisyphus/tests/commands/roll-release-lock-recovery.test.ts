import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { git } from "@r5n/cli-core/testing";
import { resolveReleasePushRecordPath, resolveReleaseRunLockPath } from "../../src/services/release/run-lock";
import { ReleaseLedger } from "../../src/services/release-ledger";
import { CLI_PATH, runSis } from "../helpers/cli";
import { type Fixture, makeConfig, RELEASE_TAG, releaseFixtureFactory } from "../helpers/release-orchestrator";
import {
  createGitInterloper,
  createStalledPush,
  holdReleaseRunLock,
  type RunLockHolder,
  type StalledPush,
} from "../helpers/release-race";
import { runRoll, runRollJson } from "../helpers/roll";

const EXECUTABLE_MODE = 0o755;
const POLL_INTERVAL_MS = 20;
const WAIT_TIMEOUT_MS = 30_000;
const PUSH_ARGS = { changelog: false, createRelease: false, npm: false, push: true, tags: true };
const PUSH_FLAGS = ["--push", "--tags", "--no-changelog", "--no-npm", "--no-create-release", "--yes", "--json"];
const LOCK_WARNING = "Could not release the release run lock";
const RUN_LOCK_HELD = "Another release is running in this repository";
const PUSH_STILL_RUNNING = "A release push started by an earlier run is still running";
const PUSH_REJECTED = "Remote origin rejected the release push; no release ref reached origin";

function rejectRemoteTags(remote: string): string {
  const hookPath = join(remote, "hooks/update");
  writeFileSync(hookPath, '#!/bin/sh\ncase "$1" in\n  refs/tags/*) exit 1 ;;\nesac\nexit 0\n');
  chmodSync(hookPath, EXECUTABLE_MODE);
  return hookPath;
}

async function remoteRef(fixture: Fixture, ref: string): Promise<string> {
  return (await git(fixture.root, "ls-remote", fixture.remote, ref)).split("\t")[0] ?? "";
}

async function waitFor(condition: () => boolean | Promise<boolean>, description: string): Promise<void> {
  const deadline = Date.now() + WAIT_TIMEOUT_MS;
  while (!(await condition())) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${description}`);
    await Bun.sleep(POLL_INTERVAL_MS);
  }
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function errorOf(stdout: string): Record<string, unknown> {
  return (JSON.parse(stdout) as { error: Record<string, unknown> }).error;
}

describe("release run lock recovery", () => {
  const setupFixture = releaseFixtureFactory();
  const holders: RunLockHolder[] = [];
  let fixture: Fixture;
  let baseCommit: string;

  beforeEach(async () => {
    fixture = await setupFixture(false);
    baseCommit = await git(fixture.root, "rev-parse", "HEAD");
  });

  const stalledPushes: StalledPush[] = [];

  afterEach(async () => {
    for (const holder of holders.splice(0)) await holder.kill();
    for (const stalled of stalledPushes.splice(0)) stalled.release();
  });

  test("abort refuses before it inspects the remote while the run that started the push still holds the lock", async () => {
    const hookPath = rejectRemoteTags(fixture.remote);
    await expect(runRoll(makeConfig(fixture.root), PUSH_ARGS)).rejects.toThrow("no release ref reached origin");
    rmSync(hookPath);
    const releaseCommit = await git(fixture.root, "rev-parse", "HEAD");
    const ledger = await ReleaseLedger.loadActive(fixture.root);
    if (!ledger) throw new Error("Expected an active release ledger");
    await ledger.setPhase("external");
    await ledger.markPush("started");
    const ledgerText = readFileSync(ledger.activePath, "utf-8");
    const holder = await holdReleaseRunLock(fixture.root);
    holders.push(holder);
    const interloper = await createGitInterloper(
      fixture.root,
      { afterGit: true, fireOn: "ls-remote", matchPrefix: true },
      { kind: "push", remote: fixture.remote },
    );

    const result = await runSis(["roll", "--abort", "--json"], { cwd: fixture.root, env: interloper.env });

    expect(result.exitCode).toBe(1);
    expect(errorOf(result.stdout)).toMatchObject({ message: RUN_LOCK_HELD });
    expect(interloper.fired()).toBe(false);
    expect(await git(fixture.root, "rev-parse", "HEAD")).toBe(releaseCommit);
    expect(await git(fixture.root, "tag", "--list", RELEASE_TAG)).toBe(RELEASE_TAG);
    expect(await remoteRef(fixture, "refs/heads/main")).toBe(baseCommit);
    expect(readFileSync(ledger.activePath, "utf-8")).toBe(ledgerText);
  });

  test("abort and resume wait for the push of a killed roll, and resume completes it once it has landed", async () => {
    const stalled = await createStalledPush(fixture.root);
    stalledPushes.push(stalled);
    const roll = Bun.spawn([process.execPath, CLI_PATH, "roll", ...PUSH_FLAGS], {
      cwd: fixture.root,
      env: stalled.env,
      stderr: "ignore",
      stdout: "ignore",
    });
    const recordPath = await resolveReleasePushRecordPath(fixture.root);
    await waitFor(() => stalled.started() && existsSync(recordPath), "the release push to start and be recorded");
    roll.kill("SIGKILL");
    await roll.exited;
    const releaseCommit = await git(fixture.root, "rev-parse", "HEAD");
    expect(releaseCommit).not.toBe(baseCommit);
    const { pid } = JSON.parse(readFileSync(recordPath, "utf-8")) as { pid: number };
    expect(isAlive(pid)).toBe(true);

    for (const mode of ["--abort", "--resume"]) {
      const refused = await runSis(["roll", mode, "--json"], { cwd: fixture.root });
      expect(refused.exitCode).toBe(1);
      expect(errorOf(refused.stdout)).toMatchObject({ message: PUSH_STILL_RUNNING });
    }
    expect(await git(fixture.root, "rev-parse", "HEAD")).toBe(releaseCommit);
    expect(await git(fixture.root, "tag", "--list", RELEASE_TAG)).toBe(RELEASE_TAG);
    expect((await ReleaseLedger.loadActive(fixture.root))?.data.operations.push?.state).toBe("started");

    stalled.release();
    await waitFor(() => !isAlive(pid), "the orphaned push to exit");
    expect(await remoteRef(fixture, "refs/heads/main")).toBe(releaseCommit);

    const resumed = await runSis(["roll", "--resume", "--json"], { cwd: fixture.root });

    expect(resumed.exitCode).toBe(0);
    expect(JSON.parse(resumed.stdout)).toMatchObject({ mode: "resume", status: "completed" });
    expect(await ReleaseLedger.loadActive(fixture.root)).toBeNull();
    expect(existsSync(recordPath)).toBe(false);
    expect(existsSync(await resolveReleaseRunLockPath(fixture.root))).toBe(false);
  });

  test("a completed release whose run lock cannot be released still succeeds and warns on stderr", async () => {
    const interloper = await createGitInterloper(
      fixture.root,
      { fireOn: "push --atomic", matchPrefix: true },
      { kind: "drop-run-lock" },
    );

    const result = await runSis(["roll", ...PUSH_FLAGS], { cwd: fixture.root, env: interloper.env });

    expect(interloper.fired()).toBe(true);
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({ status: "completed" });
    expect(result.stderr).toContain(LOCK_WARNING);
    expect(await remoteRef(fixture, "refs/heads/main")).toBe(await git(fixture.root, "rev-parse", "HEAD"));
  });

  test("a failed release whose run lock cannot be released reports its own error and warns on stderr", async () => {
    rejectRemoteTags(fixture.remote);
    const interloper = await createGitInterloper(
      fixture.root,
      { fireOn: "push --atomic", matchPrefix: true },
      { kind: "drop-run-lock" },
    );

    const result = await runSis(["roll", ...PUSH_FLAGS], { cwd: fixture.root, env: interloper.env });

    expect(interloper.fired()).toBe(true);
    expect(result.exitCode).toBe(1);
    expect(errorOf(result.stdout)).toMatchObject({ message: PUSH_REJECTED });
    expect(result.stderr).toContain(LOCK_WARNING);
  });

  test("a failed release keeps its error tag when its run lock disappeared during the push", async () => {
    const lockPath = await resolveReleaseRunLockPath(fixture.root);
    const hookPath = join(fixture.remote, "hooks/update");
    writeFileSync(hookPath, `#!/bin/sh\nrm -f '${lockPath}'\ncase "$1" in\n  refs/tags/*) exit 1 ;;\nesac\nexit 0\n`);
    chmodSync(hookPath, EXECUTABLE_MODE);

    const { error } = await runRollJson(makeConfig(fixture.root), PUSH_ARGS);

    expect(error).toMatchObject({ _tag: "ReleasePushNotApplied", message: PUSH_REJECTED });
    expect(existsSync(lockPath)).toBe(false);
  });
});
