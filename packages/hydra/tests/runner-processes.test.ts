import { afterEach, describe, expect, test } from "bun:test";
import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  addDownload,
  addRunner,
  cleanupFleets,
  FAILURE,
  type Fleet,
  fixture,
  OLD_VERSION,
  run,
  SUCCESS,
  script,
  VERSION,
} from "./helpers/runner-fleet";

const WAIT_MS = 10_000;
const POLL_MS = 20;
const SETTLE_MS = 300;
const STALE_AGE_SECONDS = 3_600;
const MS_PER_SECOND = 1_000;
const SECRET = "operator-secret-value";
const started: string[] = [];
const unrelated: ChildProcess[] = [];

const LOOPING_RUN = "#!/bin/sh\necho ready > started\nwhile true; do sleep 1; done\n";
const LISTENER_RUN = '#!/bin/bash\nDIR="$(cd -P "$(dirname "$0")" && pwd)"\n"$DIR/bin/Runner.Listener" &\nwait\n';
const SLOW_LISTENER = `#!/bin/sh
root="$(cd -P "$(dirname "$0")/.." && pwd)"
trap 'sleep 1; touch "$root/listener-exited"; exit 0' TERM
touch "$root/listening"
while true; do sleep 0.1; done
`;
const WORKER_RUN = '#!/bin/bash\nDIR="$(cd -P "$(dirname "$0")" && pwd)"\n"$DIR/bin/Runner.Worker" &\nwait\n';
const WORKER =
  '#!/bin/sh\nroot="$(cd -P "$(dirname "$0")/.." && pwd)"\necho $$ > "$root/worker-pid"\nwhile true; do sleep 0.1; done\n';

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function waitFor(path: string): Promise<void> {
  const deadline = Date.now() + WAIT_MS;
  while (!existsSync(path)) {
    if (Date.now() >= deadline) throw new Error(`${path} did not appear`);
    await Bun.sleep(POLL_MS);
  }
}

function runner(f: Fleet, id: string, runScript: string, version = VERSION): string {
  const directory = addRunner(f, id, "default", version);
  script(join(directory, "run.sh"), runScript);
  started.push(directory);
  return directory;
}

function unrelatedProcess(): ChildProcess {
  const child = spawn("sleep", ["30"], { detached: true, stdio: "ignore" });
  unrelated.push(child);
  return child;
}

function stalePidFile(directory: string, pid: number): void {
  const path = join(directory, ".pid");
  writeFileSync(path, String(pid));
  const past = Date.now() / MS_PER_SECOND - STALE_AGE_SECONDS;
  utimesSync(path, past, past);
}

afterEach(async () => {
  for (const directory of started.splice(0)) {
    const path = join(directory, ".pid");
    const pid = existsSync(path) ? Number(readFileSync(path, "utf8")) : 0;
    if (pid > 1 && alive(pid)) process.kill(-pid, "SIGKILL");
  }
  for (const child of unrelated.splice(0)) child.kill("SIGKILL");
  await cleanupFleets();
});

describe("runner processes", () => {
  test("starts runners with an allowlisted environment, so jobs cannot read the operator's secrets", async () => {
    const f = fixture();
    addDownload(f.root);
    const directory = runner(
      f,
      "runner-1",
      "#!/bin/sh\nenv > env.tmp && mv env.tmp runner-env\nwhile true; do sleep 1; done\n",
    );

    const result = await run(f, ["legacy", "start"], { HYDRA_SECRET_PROBE: SECRET, LANG: "C.UTF-8" });

    expect(result.exitCode).toBe(SUCCESS);
    await waitFor(join(directory, "runner-env"));
    const environment = readFileSync(join(directory, "runner-env"), "utf8");
    expect(environment).not.toContain(SECRET);
    expect(environment).not.toContain("HYDRA_GITHUB_API_URL");
    expect(environment).toMatch(/^PATH=/m);
    expect(environment).toContain("LANG=C.UTF-8\n");
  });

  test("start reports each unprovisioned runner, starts the rest and exits 1", async () => {
    const f = fixture();
    addDownload(f.root);
    addRunner(f, "runner-1", "default", VERSION);
    const healthy = runner(f, "runner-2", LOOPING_RUN);
    const missing = addRunner(f, "runner-3", "default", VERSION);
    rmSync(missing, { recursive: true });

    const result = await run(f, ["legacy", "start", "--json"]);

    expect(result.exitCode).toBe(FAILURE);
    const report = JSON.parse(result.stdout) as { failed: { _tag: string; id: string }[]; started: string[] };
    expect(report.started).toEqual(["runner-2"]);
    expect(report.failed.map(({ _tag, id }) => `${id} ${_tag}`)).toEqual([
      "runner-1 RunnerNotProvisioned",
      "runner-3 RunnerNotProvisioned",
    ]);
    expect(result.stderr).toContain("Cannot start runner runner-1: its runner files are incomplete (no run.sh)");
    expect(result.stderr).toContain("Cannot start runner runner-3: its directory is missing");
    await waitFor(join(healthy, "started"));
    expect(existsSync(missing)).toBe(false);
  });

  test("a .pid naming a process that started later is stale: status, stop and start leave that process alone", async () => {
    const f = fixture();
    addDownload(f.root);
    const directory = runner(f, "runner-1", LOOPING_RUN);
    const other = unrelatedProcess();
    const pid = other.pid as number;
    stalePidFile(directory, pid);

    const status = await run(f, ["legacy", "status", "--json"]);
    expect(status.exitCode).toBe(SUCCESS);
    expect(JSON.parse(status.stdout).profiles[0].runners).toEqual([
      { id: "runner-1", name: "runner-1", status: "registered" },
    ]);

    const stopped = await run(f, ["legacy", "halt", "--json"]);
    await Bun.sleep(SETTLE_MS);
    expect(stopped.exitCode).toBe(SUCCESS);
    expect(JSON.parse(stopped.stdout).stalePidFiles).toEqual(["runner-1"]);
    expect(other.exitCode).toBeNull();
    expect(alive(pid)).toBe(true);
    expect(existsSync(join(directory, ".pid"))).toBe(false);

    stalePidFile(directory, pid);
    const restarted = await run(f, ["legacy", "start", "--json"]);
    expect(restarted.exitCode).toBe(SUCCESS);
    expect(JSON.parse(restarted.stdout).started).toEqual(["runner-1"]);
    await waitFor(join(directory, "started"));
    expect(Number(readFileSync(join(directory, ".pid"), "utf8"))).not.toBe(pid);
    expect(alive(pid)).toBe(true);
  });

  test("stop waits for Runner.Listener to exit before it removes the .pid file", async () => {
    const f = fixture();
    addDownload(f.root);
    const directory = runner(f, "runner-1", LISTENER_RUN);
    rmSync(join(directory, "bin/Runner.Listener"));
    script(join(directory, "bin/Runner.Listener"), SLOW_LISTENER);
    expect((await run(f, ["legacy", "start"])).exitCode).toBe(SUCCESS);
    await waitFor(join(directory, "listening"));

    const stopped = await run(f, ["legacy", "halt"]);

    expect(stopped.exitCode).toBe(SUCCESS);
    expect(existsSync(join(directory, "listener-exited"))).toBe(true);
    expect(existsSync(join(directory, ".pid"))).toBe(false);
  });

  test("update leaves a runner that is running a job on its version and exits 1", async () => {
    const f = fixture();
    addDownload(f.root);
    const directory = runner(f, "runner-1", WORKER_RUN, OLD_VERSION);
    script(join(directory, "bin/Runner.Worker"), WORKER);
    expect((await run(f, ["legacy", "start"])).exitCode).toBe(SUCCESS);
    await waitFor(join(directory, "worker-pid"));
    const worker = Number(readFileSync(join(directory, "worker-pid"), "utf8"));

    const result = await run(f, ["legacy", "update", "--json"]);

    expect(result.exitCode).toBe(FAILURE);
    expect(JSON.parse(result.stdout).skipped).toEqual([{ id: "runner-1", profile: "default", reason: "busy" }]);
    expect(result.stderr).toContain("runner-1: running a job; left on its current version until it is idle");
    expect(alive(worker)).toBe(true);
    expect(readFileSync(join(directory, "bin/Runner.Listener"), "utf8")).toBe(OLD_VERSION);
  });
});
