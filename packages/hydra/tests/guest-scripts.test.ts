import { afterEach, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type GuestLayout, guestFiles, guestLayout } from "../src/images/guest";

const EXECUTABLE_MODE = 0o755;
const PRIVATE_MODE = 0o600;
const PERMISSION_BITS = 0o777;
const SUCCESS = 0;
const FAILURE = 1;
const RUNNER_EXIT = 3;
const POLL_MS = 50;
const WAIT_LIMIT_MS = 5000;
const JIT = "eyJydW5uZXIiOiJhY21lLWxpbnV4LTFhMmIzYyJ9SGVsbG8rV29ybGQ/PQ==";
const WRAPPED_COMMANDS = ["cat", "chmod", "find", "ln", "ls", "mkdir", "mv", "rm", "sleep", "sort"];
const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { force: true, recursive: true });
});

type Guest = ReturnType<typeof guestFixture>;

function guestFixture(options: { docker?: boolean; jitWaitSeconds?: number } = {}) {
  const root = mkdtempSync(join(tmpdir(), "hydra-guest-"));
  roots.push(root);
  const dirs = Object.fromEntries(
    ["guest", "run", "state", "runner/bin", "home", "shims", "workspace"].map((name) => [name, join(root, name)]),
  ) as Record<"guest" | "home" | "run" | "runner/bin" | "shims" | "state" | "workspace", string>;
  for (const dir of Object.values(dirs)) mkdirSync(dir, { recursive: true });
  const argvLog = join(root, "argv.log");
  const runnerLog = join(root, "runner.log");
  const uid = process.getuid?.() ?? 0;
  const gid = process.getgid?.() ?? 0;
  const layout: GuestLayout = {
    ...guestLayout(options.docker ?? false),
    dockerWaitSeconds: 2,
    homeManifest: join(dirs.guest, "home.manifest"),
    jitWaitSeconds: options.jitWaitSeconds ?? 5,
    path: dirs.shims,
    runDir: dirs.run,
    runnerDir: join(root, "runner"),
    runnerGid: gid,
    runnerHome: dirs.home,
    runnerUid: uid,
    stateDir: dirs.state,
  };
  for (const file of guestFiles(layout)) {
    writeFileSync(join(dirs.guest, file.name), file.content);
    chmodSync(join(dirs.guest, file.name), file.mode);
  }
  writeFileSync(layout.homeManifest, "");

  const record = `printf '%s\\n' "\${0##*/} $*" >> '${argvLog}'`;
  for (const command of WRAPPED_COMMANDS) {
    shim(dirs.shims, command, `${record}\nPATH=/usr/bin:/bin:/usr/sbin:/sbin exec ${command} "$@"`);
  }
  shim(dirs.shims, "setpriv", `${record}\nwhile [ "$1" != -- ]; do shift; done\nshift\nexec "$@"`);
  shim(dirs.shims, "dockerd", `${record}\n/usr/bin/touch '${join(root, "dockerd.up")}'`);
  shim(dirs.shims, "docker", `${record}\n[ -e '${join(root, "dockerd.up")}' ]`);
  shim(
    join(root, "runner/bin"),
    "Runner.Listener",
    `printf 'argv=%s\\njit=%s\\nhome=%s\\nuser=%s\\n' "$*" "$ACTIONS_RUNNER_INPUT_JITCONFIG" "$HOME" "$USER" > '${runnerLog}'\nexit ${RUNNER_EXIT}`,
  );
  return { argvLog, dirs, layout, root, runnerLog };
}

function shim(dir: string, name: string, body: string): void {
  writeFileSync(join(dir, name), `#!/bin/sh\n${body}\n`, { mode: EXECUTABLE_MODE });
}

function guestCommand(guest: Guest, name: string, stdin?: string, env: Record<string, string> = {}) {
  return Bun.spawn([join(guest.dirs.guest, name)], {
    cwd: guest.root,
    env: { PATH: "/usr/bin:/bin", ...env },
    stderr: "pipe",
    stdin: stdin === undefined ? "ignore" : Buffer.from(stdin),
    stdout: "pipe",
  });
}

async function finished(proc: ReturnType<typeof guestCommand>) {
  const [exitCode, stdout, stderr] = await Promise.all([
    proc.exited,
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  return { exitCode, output: `${stdout}${stderr}` };
}

async function run(guest: Guest, name: string, stdin?: string, env?: Record<string, string>) {
  return finished(guestCommand(guest, name, stdin, env));
}

async function untilReady(guest: Guest): Promise<void> {
  const deadline = Date.now() + WAIT_LIMIT_MS;
  while ((await run(guest, "ready")).exitCode !== SUCCESS) {
    if (Date.now() > deadline) throw new Error("the guest init never became ready");
    await Bun.sleep(POLL_MS);
  }
}

function markReady(guest: Guest): void {
  writeFileSync(join(guest.dirs.run, "ready"), `${process.pid}\n`);
}

function argvLog(guest: Guest): string {
  return existsSync(guest.argvLog) ? readFileSync(guest.argvLog, "utf8") : "";
}

test("accept stores one line of configuration in a 0600 file and prints nothing", async () => {
  const guest = guestFixture();
  markReady(guest);

  const { exitCode, output } = await run(guest, "accept", `${JIT}\n`);

  expect(exitCode).toBe(SUCCESS);
  expect(output).toBe("");
  const stored = join(guest.dirs.run, "jit");
  expect(readFileSync(stored, "utf8")).toBe(`${JIT}\n`);
  expect(statSync(stored).mode & PERMISSION_BITS).toBe(PRIVATE_MODE);
  expect(argvLog(guest)).not.toContain(JIT);
  expect((await run(guest, "accept", `${JIT}\n`)).exitCode).toBe(FAILURE);
});

test.each([
  ["a guest that is not waiting", `${JIT}\n`, false, "not waiting for a runner configuration"],
  ["empty input", "", true, "holds no runner configuration"],
  ["an empty line", "\n", true, "configuration is empty"],
  ["two lines", `${JIT}\n${JIT}\n`, true, "more than one line"],
  ["a line that is not base64", `${JIT} --url=https://example.com\n`, true, "not one line of base64"],
])("accept refuses %s without echoing the input", async (_case, stdin, ready, reason) => {
  const guest = guestFixture();
  if (ready) markReady(guest);

  const { exitCode, output } = await run(guest, "accept", stdin);

  expect(exitCode).toBe(FAILURE);
  expect(output).toContain(reason);
  expect(output).not.toContain(JIT);
  expect(existsSync(join(guest.dirs.run, "jit"))).toBe(false);
});

test("init waits for the configuration, deletes it and runs the runner as the runner user", async () => {
  const guest = guestFixture();
  expect((await run(guest, "ready")).exitCode).toBe(FAILURE);
  const init = guestCommand(guest, "init");
  await untilReady(guest);

  expect((await run(guest, "accept", `${JIT}\n`)).exitCode).toBe(SUCCESS);
  const { exitCode, output } = await finished(init);

  expect(exitCode).toBe(RUNNER_EXIT);
  expect(output).toBe("");
  expect(readFileSync(guest.runnerLog, "utf8")).toBe(
    `argv=run\njit=${JIT}\nhome=${guest.dirs.home}\nuser=${guest.layout.runnerUser}\n`,
  );
  const setpriv = argvLog(guest)
    .split("\n")
    .find((line) => line.startsWith("setpriv "));
  expect(setpriv).toBe(
    `setpriv --reuid=${guest.layout.runnerUid} --regid=${guest.layout.runnerGid} --init-groups --inh-caps=-all --no-new-privs -- ${guest.layout.runnerDir}/bin/Runner.Listener run`,
  );
  expect(argvLog(guest)).not.toContain(JIT);
  expect(existsSync(join(guest.dirs.run, "jit"))).toBe(false);
  expect((await run(guest, "ready")).exitCode).toBe(FAILURE);
  expect((await run(guest, "accept", `${JIT}\n`)).exitCode).toBe(FAILURE);
});

test("init gives up when no configuration arrives in time and ready then reports it gone", async () => {
  const guest = guestFixture({ jitWaitSeconds: 1 });

  const { exitCode, output } = await finished(guestCommand(guest, "init"));

  expect(exitCode).toBe(FAILURE);
  expect(output).toContain("no runner configuration arrived within 1 s");
  expect(existsSync(guest.runnerLog)).toBe(false);
  expect((await run(guest, "ready")).output).toContain("the guest init is not running");
  const accepted = await run(guest, "accept", `${JIT}\n`);
  expect(accepted.exitCode).toBe(FAILURE);
  expect(accepted.output).toContain("not waiting for a runner configuration");
  expect(existsSync(join(guest.dirs.run, "jit"))).toBe(false);
});

test("init in the Docker image reports ready only once dockerd answers", async () => {
  const guest = guestFixture({ docker: true });
  const init = guestCommand(guest, "init");
  await untilReady(guest);

  expect(argvLog(guest)).toContain("dockerd --group docker");
  expect(existsSync(join(guest.root, "dockerd.up"))).toBe(true);
  expect((await run(guest, "accept", `${JIT}\n`)).exitCode).toBe(SUCCESS);
  expect((await finished(init)).exitCode).toBe(RUNNER_EXIT);
});

test("the production layout runs the runner as uid 1001 and keeps the configuration on the RAM disk", () => {
  const layout = guestFiles(guestLayout(false)).find((file) => file.name === "layout");
  const docker = guestFiles(guestLayout(true)).find((file) => file.name === "layout");

  expect(layout?.content).toContain("HYDRA_RUNNER_UID='1001'\nHYDRA_RUNNER_GID='1001'");
  expect(layout?.content).toContain("HYDRA_RUN_DIR='/run/hydra'");
  expect(layout?.content).toContain("HYDRA_DOCKER='0'");
  expect(docker?.content).toContain("HYDRA_DOCKER='1'");
  expect(() => guestFiles({ ...guestLayout(false), runDir: "/run/hydra'; rm -rf /; '" })).toThrow(
    "Refused guest layout value for HYDRA_RUN_DIR",
  );
});

test.each([
  ["a fresh guest", () => {}, SUCCESS, ""],
  [
    "a guest that already started a job",
    (guest: Guest) => writeFileSync(join(guest.dirs.state, "job-started"), ""),
    FAILURE,
    "this guest has already started a job",
  ],
  [
    "a workspace with files",
    (guest: Guest) => writeFileSync(join(guest.dirs.workspace, "left.txt"), "x"),
    FAILURE,
    "the workspace is not empty",
  ],
  [
    "a home with files the image lacks",
    (guest: Guest) => writeFileSync(join(guest.dirs.home, ".planted"), "x"),
    FAILURE,
    "the home holds files the image does not",
  ],
  [
    "a configuration still on the guest",
    (guest: Guest) => writeFileSync(join(guest.dirs.run, "jit"), JIT),
    FAILURE,
    "the runner configuration is still on the guest",
  ],
])("the job-started canary on %s", async (_case, prepare, expected, reason) => {
  const guest = guestFixture();
  prepare(guest);

  const { exitCode, output } = await run(guest, "canary.sh", undefined, { GITHUB_WORKSPACE: guest.dirs.workspace });

  expect(exitCode).toBe(expected);
  expect(output).toBe(reason ? `::error::Hydra stopped this job: ${reason}\n` : "");
  if (expected === SUCCESS) expect((await run(guest, "canary.sh")).output).toContain("already started a job");
});
