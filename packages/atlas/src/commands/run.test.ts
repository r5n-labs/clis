import { beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, readFileSync, realpathSync } from "node:fs";
import { join, relative } from "node:path";
import { Exit, UsageError } from "@r5n/cli-core";
import { tempDirectoryFactory, until } from "@r5n/cli-core/testing";
import { CLI_SHEBANG } from "@r5n/tools/builder";
import { version } from "../../package.json";
import { CLI_ENTRY, caught, cliEnv, spawnAtlas, testContext, writeJson, writeText } from "../testing/helpers";
import { run, runChild } from "./run";

const CHILD_KEEPALIVE_INTERVAL_MS = 1_000;
const EXECUTABLE_FILE_MODE = 0o755;
const SIGNAL_EXIT_CODE = 42;
const TERMINATED_BY_SIGTERM = 143;
const CHILD_EXIT_CODE = 7;
const SECOND_SIGNAL_GRACE_MS = 300;
const TEST_TIMEOUT_MS = 5_000;
const USAGE_EXIT_CODE = 2;
const TERMINAL_COLUMNS = 80;
const TERMINAL_ROWS = 24;
const REDIRECTED_EXEC = 'exec 3<"$(tty)" 3<&-; exec "$0" "$@" </dev/null >/dev/null 2>&1';
const NON_FORWARDING_SHELL = '"$0" "$@"; :';
const PROBE_SIGNAL = 0;
const HELPER_SECONDS = 30;
const FORWARDING_WRAPPER = [
  "const child = Bun.spawn(process.argv.slice(2), { stdio: ['inherit', 'inherit', 'inherit'] });",
  'process.on("SIGTERM", () => child.kill("SIGTERM"));',
  "process.exit(await child.exited);",
].join("\n");

const tempRoot = tempDirectoryFactory("atlas-run-");
let tmpRoot: string;
let home: string;
let project: string;

beforeEach(() => {
  tmpRoot = tempRoot();
  home = join(tmpRoot, "home");
  project = join(tmpRoot, "repo");
  writeJson(join(project, ".atlas", "config.json"), { profiles: {} });
});

function runContext(input: { command: string[]; cwd?: string; profile?: string }) {
  return testContext(run, {
    args: { cwd: input.cwd, profile: input.profile },
    positionals: { command: input.command },
  });
}

function writerCommand(path: string, body = "spawned"): string[] {
  return [process.execPath, "-e", `await Bun.write(${JSON.stringify(path)}, ${JSON.stringify(body)})`];
}

async function waitForFile(path: string): Promise<string> {
  await until(() => existsSync(path), path, { timeoutMs: TEST_TIMEOUT_MS });
  return readFileSync(path, "utf8");
}

async function withTimeout<T>(promise: Promise<T>): Promise<T> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timeoutId = setTimeout(() => reject(new Error("Timed out waiting for process exit")), TEST_TIMEOUT_MS);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId);
  }
}

type ChildReport = { pid: number; terminal: boolean };

function signalRecorder(signal: string, log: string, ready: string): string {
  return [
    'import { appendFileSync, closeSync, openSync, renameSync, writeFileSync } from "node:fs";',
    `process.on(${JSON.stringify(signal)}, () => {`,
    `  appendFileSync(${JSON.stringify(log)}, ${JSON.stringify(`${signal}\n`)});`,
    `  setTimeout(() => process.exit(${SIGNAL_EXIT_CODE}), ${SECOND_SIGNAL_GRACE_MS});`,
    "});",
    "let terminal = true;",
    'try { closeSync(openSync("/dev/tty", "r")); } catch { terminal = false; }',
    `writeFileSync(${JSON.stringify(`${ready}.pending`)}, JSON.stringify({ pid: process.pid, terminal }));`,
    `renameSync(${JSON.stringify(`${ready}.pending`)}, ${JSON.stringify(ready)});`,
    `setInterval(() => {}, ${CHILD_KEEPALIVE_INTERVAL_MS});`,
  ].join("\n");
}

type ReloadingChildReport = { helper: number; pid: number };

function reloadingChild(signal: string, log: string, ready: string): string {
  return [
    'import { appendFileSync, renameSync, writeFileSync } from "node:fs";',
    `process.on(${JSON.stringify(signal)}, () => appendFileSync(${JSON.stringify(log)}, ${JSON.stringify(`${signal}\n`)}));`,
    `const helper = Bun.spawn(["sleep", "${HELPER_SECONDS}"], { stdio: ["ignore", "ignore", "ignore"] });`,
    `writeFileSync(${JSON.stringify(`${ready}.pending`)}, JSON.stringify({ helper: helper.pid, pid: process.pid }));`,
    `renameSync(${JSON.stringify(`${ready}.pending`)}, ${JSON.stringify(ready)});`,
    `setInterval(() => {}, ${CHILD_KEEPALIVE_INTERVAL_MS});`,
  ].join("\n");
}

async function waitForChild(ready: string): Promise<ChildReport> {
  return JSON.parse(await waitForFile(ready)) as ChildReport;
}

function atlasRunArgv(signal: string, log: string, ready: string, wrapper: string[] = []): string[] {
  return [
    process.execPath,
    "--no-env-file",
    CLI_ENTRY,
    "run",
    "--",
    ...wrapper,
    process.execPath,
    "-e",
    signalRecorder(signal, log, ready),
  ];
}

function sendIfPresent(target: number, signal: NodeJS.Signals | typeof PROBE_SIGNAL): boolean {
  try {
    process.kill(target, signal);
    return true;
  } catch {
    return false;
  }
}

function isAlive(pid: number): boolean {
  return sendIfPresent(pid, PROBE_SIGNAL);
}

function killLeftovers(atlas: { exitCode: number | null; pid: number }, children: ChildReport[]): void {
  if (atlas.exitCode === null) sendIfPresent(-atlas.pid, "SIGKILL");
  for (const { pid } of children) {
    sendIfPresent(-pid, "SIGKILL");
    sendIfPresent(pid, "SIGKILL");
  }
}

describe("atlas run in process", () => {
  test("returns the child's exit code instead of exiting the process", async () => {
    const { ctx } = runContext({ command: [process.execPath, "-e", `process.exit(${CHILD_EXIT_CODE})`], cwd: project });

    expect(await run.run?.(ctx)).toBe(CHILD_EXIT_CODE);
  });

  test("normalises a relative cwd and removes its signal handlers afterwards", async () => {
    const output = join(tmpRoot, "pwd.txt");
    const listeners = ["SIGINT", "SIGTERM", "SIGHUP"].map((signal) => process.listenerCount(signal));
    const { ctx } = runContext({
      command: [process.execPath, "-e", `await Bun.write(${JSON.stringify(output)}, process.cwd())`],
      cwd: relative(process.cwd(), project),
    });

    expect(await run.run?.(ctx)).toBe(0);
    expect(realpathSync(readFileSync(output, "utf8").trim())).toBe(project);
    expect(["SIGINT", "SIGTERM", "SIGHUP"].map((signal) => process.listenerCount(signal))).toEqual(listeners);
  });

  test("rejects an explicitly empty profile value as a usage error before spawning", async () => {
    const output = join(tmpRoot, "spawned.txt");
    const { ctx } = runContext({ command: writerCommand(output), cwd: project, profile: "" });

    const error = await caught(run.run?.(ctx) ?? Promise.resolve());

    expect(error).toBeInstanceOf(UsageError);
    expect((error as UsageError).message).toBe("--profile must include at least one profile");
    expect(existsSync(output)).toBe(false);
  });

  test("does not echo argument contents when the child cannot be started", async () => {
    const secret = "argument-secret-value";
    const { ctx } = runContext({ command: ["echo", `${secret}\0tail`], cwd: project });

    const error = await caught(run.run?.(ctx) ?? Promise.resolve());

    expect(error).toBeInstanceOf(Exit);
    expect((error as Exit)._tag).toBe("AtlasSpawnFailed");
    expect((error as Exit).message).toStartWith("Failed to start command: echo");
    expect((error as Exit).message).not.toContain(secret);
    expect((error as Exit).cause).toBeUndefined();
  });
});

describe("atlas run through the CLI", () => {
  test.each([
    { expected: "default", selection: [] },
    { expected: "selected", selection: ["--profile", "selected"] },
  ])("delivers inherited and composed profile values to the child: $expected", async ({ expected, selection }) => {
    writeJson(join(project, ".atlas", "config.json"), {
      defaults: { profiles: ["default"] },
      profiles: {
        default: { vars: { ATLAS_TEST_DEFAULT: "applied", ATLAS_TEST_OVERLAP: "default" } },
        selected: { vars: { ATLAS_TEST_OVERLAP: "selected" } },
      },
    });
    const childScript =
      "console.log(JSON.stringify([process.env.ATLAS_TEST_KEEP, process.env.ATLAS_TEST_OVERLAP, process.env.ATLAS_TEST_DEFAULT]))";

    const result = await spawnAtlas(
      ["run", "--cwd", project, ...selection, "--", process.execPath, "-e", childScript],
      { cwd: tmpRoot, env: { ATLAS_TEST_KEEP: "inherited", ATLAS_TEST_OVERLAP: "process" }, home },
    );

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual(["inherited", expected, "applied"]);
  });

  test("passes the child's exit code through", async () => {
    const result = await spawnAtlas(["run", "--", process.execPath, "-e", `process.exit(${CHILD_EXIT_CODE})`], {
      cwd: project,
      home,
    });

    expect(result.exitCode).toBe(CHILD_EXIT_CODE);
  });

  test("passes child flags through unchanged after --", async () => {
    const result = await spawnAtlas(["run", "--cwd", project, "--", "echo", "a", "--version", "-h", "b"], {
      cwd: tmpRoot,
      home,
    });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe("a --version -h b\n");
  });

  test.each([
    { childArgs: ["--cwd", "sub"] },
    { childArgs: ["-p", "dev"] },
    { childArgs: ["--profile=dev"] },
    { childArgs: ["-h"] },
    { childArgs: ["--help"] },
    { childArgs: ["--json"] },
    { childArgs: ["-v"] },
    { childArgs: ["--watch"] },
    { childArgs: ["--", "x"] },
  ])("passes $childArgs after the command to the child unchanged without --", async ({ childArgs }) => {
    const result = await spawnAtlas(["run", "--cwd", project, "echo", "a", ...childArgs], { cwd: tmpRoot, home });

    expect(result).toMatchObject({ exitCode: 0, stderr: "", stdout: `a ${childArgs.join(" ")}\n` });
  });

  test("applies the Atlas options before the command and leaves the same flags after it to the child", async () => {
    writeJson(join(project, ".atlas", "config.json"), {
      profiles: { atlas: { vars: { ATLAS_TEST_PROFILE: "atlas" } }, child: { vars: { ATLAS_TEST_PROFILE: "child" } } },
    });
    const script = join(tmpRoot, "child.ts");
    writeText(script, "console.log(JSON.stringify([process.env.ATLAS_TEST_PROFILE, process.argv.slice(2)]));");

    const result = await spawnAtlas(
      ["run", "-p", "atlas", process.execPath, script, "--profile", "child", "-h", "--", "-p"],
      { cwd: project, home },
    );

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual(["atlas", ["--profile", "child", "-h", "--", "-p"]]);
  });

  test("shows the passthrough usage in run help", async () => {
    const result = await spawnAtlas(["run", "--help"], { cwd: project, home });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("atlas run [options] [--] <command...>");
  });

  test("rejects unknown options before -- as a usage error", async () => {
    const output = join(tmpRoot, "spawned.txt");
    const result = await spawnAtlas(["run", "--watch", "--", ...writerCommand(output)], { cwd: project, home });

    expect(result.exitCode).toBe(USAGE_EXIT_CODE);
    expect(result.stderr).toContain("--watch");
    expect(existsSync(output)).toBe(false);
  });

  test("rejects --json because the child owns stdout", async () => {
    const output = join(tmpRoot, "spawned.txt");
    const result = await spawnAtlas(["run", "--json", "--", ...writerCommand(output)], { cwd: project, home });

    expect(result.exitCode).toBe(USAGE_EXIT_CODE);
    expect(JSON.parse(result.stdout).error).toMatchObject({ _tag: "UsageError", exitCode: USAGE_EXIT_CODE });
    expect(existsSync(output)).toBe(false);
  });

  test("keeps the global version flag working", async () => {
    const result = await spawnAtlas(["-v"], { cwd: project, home });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain(version);
  });

  test.each([
    { body: "TOKEN=nul-secret\0tail\n", file: "nul.env", profile: "envfile", source: "env file" },
    { body: "nul-secret\0tail", file: "nul.secret", profile: "secret", source: "the secrets of profile secret" },
  ])("refuses a NUL byte from the $source without printing the value", async ({ body, file, profile, source }) => {
    writeText(join(project, file), body);
    writeJson(join(project, ".atlas", "config.json"), {
      profiles: { envfile: { envFiles: ["nul.env"] }, secret: { secrets: { TOKEN: { file: "nul.secret" } } } },
    });
    const output = join(tmpRoot, "spawned.txt");

    const result = await spawnAtlas(["run", "-p", profile, "--", ...writerCommand(output)], { cwd: project, home });

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain(`Value of TOKEN from ${source}`);
    expect(result.stderr).toContain("contains a NUL byte");
    expect(result.stdout + result.stderr).not.toContain("nul-secret");
    expect(existsSync(output)).toBe(false);
  });
});

describe("atlas run signal handling", () => {
  test("forwards a signal that arrives before the child exists once the child is spawned", async () => {
    let listening = 0;
    const exitCode = await runChild((ownGroup) => {
      listening = process.listenerCount("SIGTERM");
      process.emit("SIGTERM", "SIGTERM");
      return Bun.spawn([process.execPath, "-e", "setTimeout(() => {}, 30_000)"], {
        detached: ownGroup,
        stdin: "ignore",
      });
    });

    expect(listening).toBeGreaterThan(0);
    expect(exitCode).toBe(TERMINATED_BY_SIGTERM);
    expect(process.listenerCount("SIGTERM")).toBe(0);
  });

  test.each(["SIGTERM", "SIGINT", "SIGHUP"] as const)(
    "forwards a %s sent to atlas without a terminal to the child once and returns the child's exit code",
    async (signal) => {
      const ready = join(tmpRoot, "ready");
      const log = join(tmpRoot, "signals.log");
      const atlas = Bun.spawn(atlasRunArgv(signal, log, ready), {
        cwd: project,
        detached: true,
        env: cliEnv(home),
        stderr: "ignore",
        stdin: "ignore",
        stdout: "ignore",
      });

      const children: ChildReport[] = [];
      try {
        const child = await waitForChild(ready);
        children.push(child);
        atlas.kill(signal);

        expect(await withTimeout(atlas.exited)).toBe(SIGNAL_EXIT_CODE);
        expect(readFileSync(log, "utf8")).toBe(`${signal}\n`);
        expect(() => process.kill(child.pid, 0)).toThrow();
      } finally {
        killLeftovers(atlas, children);
      }
    },
    TEST_TIMEOUT_MS * 2,
  );

  test.each(["SIGTERM", "SIGINT", "SIGHUP"] as const)(
    "delivers a %s sent to atlas's whole process group without a terminal to the child once",
    async (signal) => {
      const ready = join(tmpRoot, "ready");
      const log = join(tmpRoot, "signals.log");
      const atlas = Bun.spawn(atlasRunArgv(signal, log, ready), {
        cwd: project,
        detached: true,
        env: cliEnv(home),
        stderr: "ignore",
        stdin: "ignore",
        stdout: "ignore",
      });

      const children: ChildReport[] = [];
      try {
        const child = await waitForChild(ready);
        children.push(child);
        process.kill(-atlas.pid, signal);

        expect(await withTimeout(atlas.exited)).toBe(SIGNAL_EXIT_CODE);
        expect(readFileSync(log, "utf8")).toBe(`${signal}\n`);
        expect(child.terminal).toBe(false);
        expect(() => process.kill(child.pid, 0)).toThrow();
      } finally {
        killLeftovers(atlas, children);
      }
    },
    TEST_TIMEOUT_MS * 2,
  );

  test.each([
    { send: (atlas: { kill: (signal: NodeJS.Signals) => void }) => atlas.kill("SIGTERM"), target: "PID" },
    { send: (atlas: { pid: number }) => process.kill(-atlas.pid, "SIGTERM"), target: "process group" },
  ])(
    "delivers a SIGTERM sent to atlas's $target without a terminal once to a subprocess the child does not signal",
    async ({ send }) => {
      const ready = join(tmpRoot, "ready");
      const log = join(tmpRoot, "signals.log");
      const atlas = Bun.spawn(atlasRunArgv("SIGTERM", log, ready, ["sh", "-c", NON_FORWARDING_SHELL]), {
        cwd: project,
        detached: true,
        env: cliEnv(home),
        stderr: "ignore",
        stdin: "ignore",
        stdout: "ignore",
      });

      const children: ChildReport[] = [];
      try {
        const grandchild = await waitForChild(ready);
        children.push(grandchild);
        send(atlas);

        expect(await withTimeout(atlas.exited)).toBe(TERMINATED_BY_SIGTERM);
        await until(() => !isAlive(grandchild.pid), "the grandchild to exit", { timeoutMs: TEST_TIMEOUT_MS });
        expect(readFileSync(log, "utf8")).toBe("SIGTERM\n");
        expect(grandchild.terminal).toBe(false);
      } finally {
        killLeftovers(atlas, children);
      }
    },
    TEST_TIMEOUT_MS * 2,
  );

  test.each([
    { send: (atlas: { kill: (signal: NodeJS.Signals) => void }) => atlas.kill("SIGTERM"), target: "PID" },
    { send: (atlas: { pid: number }) => process.kill(-atlas.pid, "SIGTERM"), target: "process group" },
  ])(
    "delivers a SIGTERM sent to atlas's $target without a terminal once to the subprocess of a forwarding wrapper",
    async ({ send }) => {
      const ready = join(tmpRoot, "ready");
      const log = join(tmpRoot, "signals.log");
      const wrapper = join(tmpRoot, "forward.ts");
      writeText(wrapper, FORWARDING_WRAPPER);
      const atlas = Bun.spawn(atlasRunArgv("SIGTERM", log, ready, [process.execPath, wrapper]), {
        cwd: project,
        detached: true,
        env: cliEnv(home),
        stderr: "ignore",
        stdin: "ignore",
        stdout: "ignore",
      });

      const children: ChildReport[] = [];
      try {
        const grandchild = await waitForChild(ready);
        children.push(grandchild);
        send(atlas);

        expect(await withTimeout(atlas.exited)).toBe(SIGNAL_EXIT_CODE);
        expect(readFileSync(log, "utf8")).toBe("SIGTERM\n");
        expect(isAlive(grandchild.pid)).toBe(false);
      } finally {
        killLeftovers(atlas, children);
      }
    },
    TEST_TIMEOUT_MS * 2,
  );

  test(
    "delivers a SIGHUP sent to atlas's PID without a terminal to the child alone and keeps its subprocesses running",
    async () => {
      const ready = join(tmpRoot, "ready");
      const log = join(tmpRoot, "signals.log");
      const atlas = Bun.spawn(
        [
          process.execPath,
          "--no-env-file",
          CLI_ENTRY,
          "run",
          "--",
          process.execPath,
          "-e",
          reloadingChild("SIGHUP", log, ready),
        ],
        { cwd: project, detached: true, env: cliEnv(home), stderr: "ignore", stdin: "ignore", stdout: "ignore" },
      );

      const children: ChildReport[] = [];
      try {
        const child = JSON.parse(await waitForFile(ready)) as ReloadingChildReport;
        children.push({ pid: child.pid, terminal: false }, { pid: child.helper, terminal: false });
        atlas.kill("SIGHUP");
        await waitForFile(log);
        await Bun.sleep(SECOND_SIGNAL_GRACE_MS);

        expect(readFileSync(log, "utf8")).toBe("SIGHUP\n");
        expect(isAlive(child.pid)).toBe(true);
        expect(isAlive(child.helper)).toBe(true);

        atlas.kill("SIGTERM");

        expect(await withTimeout(atlas.exited)).toBe(TERMINATED_BY_SIGTERM);
        await until(() => !isAlive(child.helper), "the helper to exit", { timeoutMs: TEST_TIMEOUT_MS });
      } finally {
        killLeftovers(atlas, children);
      }
    },
    TEST_TIMEOUT_MS * 2,
  );

  test(
    "delivers a terminal interrupt to the child once instead of forwarding a second SIGINT",
    async () => {
      const ready = join(tmpRoot, "ready");
      const log = join(tmpRoot, "signals.log");
      const terminal = new Bun.Terminal({ cols: TERMINAL_COLUMNS, data: () => undefined, rows: TERMINAL_ROWS });
      const atlas = Bun.spawn(atlasRunArgv("SIGINT", log, ready), {
        cwd: project,
        detached: true,
        env: cliEnv(home),
        terminal,
      });

      const children: ChildReport[] = [];
      try {
        children.push(await waitForChild(ready));
        process.kill(-atlas.pid, "SIGINT");

        expect(await withTimeout(atlas.exited)).toBe(SIGNAL_EXIT_CODE);
        expect(readFileSync(log, "utf8")).toBe("SIGINT\n");
      } finally {
        killLeftovers(atlas, children);
        terminal.close();
      }
    },
    TEST_TIMEOUT_MS * 2,
  );

  test(
    "keeps the child on the controlling terminal and delivers Ctrl-C once when atlas's stdio is redirected",
    async () => {
      const ready = join(tmpRoot, "ready");
      const log = join(tmpRoot, "signals.log");
      const terminal = new Bun.Terminal({ cols: TERMINAL_COLUMNS, data: () => undefined, rows: TERMINAL_ROWS });
      const atlas = Bun.spawn(["sh", "-c", REDIRECTED_EXEC, ...atlasRunArgv("SIGINT", log, ready)], {
        cwd: project,
        detached: true,
        env: cliEnv(home),
        terminal,
      });

      const children: ChildReport[] = [];
      try {
        const child = await waitForChild(ready);
        children.push(child);
        process.kill(-atlas.pid, "SIGINT");

        expect(await withTimeout(atlas.exited)).toBe(SIGNAL_EXIT_CODE);
        expect(readFileSync(log, "utf8")).toBe("SIGINT\n");
        expect(child.terminal).toBe(true);
      } finally {
        killLeftovers(atlas, children);
        terminal.close();
      }
    },
    TEST_TIMEOUT_MS * 2,
  );
});

describe("atlas run ignores the caller's dotenv files", () => {
  test("an executable with the published shebang keeps .env values out of the child and secrets", async () => {
    const caller = join(tmpRoot, "caller");
    const entry = join(tmpRoot, "atlas-bin");
    writeText(join(caller, ".env"), "ATLAS_LEAKED=from-dotenv\nATLAS_SECRET_SOURCE=from-dotenv\n");
    writeText(join(caller, ".env.local"), "ATLAS_LEAKED_LOCAL=from-dotenv-local\n");
    writeJson(join(caller, ".atlas", "config.json"), {
      profiles: { leak: {}, secret: { secrets: { TOKEN: { env: "ATLAS_SECRET_SOURCE" } } } },
    });
    writeText(entry, `${CLI_SHEBANG}\nimport ${JSON.stringify(CLI_ENTRY)};\n`);
    chmodSync(entry, EXECUTABLE_FILE_MODE);
    const childScript =
      "console.log(JSON.stringify([process.env.ATLAS_LEAKED ?? null, process.env.ATLAS_LEAKED_LOCAL ?? null]))";
    const options = { cwd: caller, env: cliEnv(home), stderr: "pipe", stdin: "ignore", stdout: "pipe" } as const;

    const leak = Bun.spawnSync(
      [entry, "run", "-p", "leak", "--", process.execPath, "--no-env-file", "-e", childScript],
      options,
    );
    const secret = Bun.spawnSync([entry, "run", "-p", "secret", "--", process.execPath, "-e", ""], options);

    expect(leak.exitCode).toBe(0);
    expect(JSON.parse(leak.stdout.toString())).toEqual([null, null]);
    expect(secret.exitCode).toBe(1);
    expect(secret.stderr.toString()).toContain("Missing required secret TOKEN: env ATLAS_SECRET_SOURCE is not set");
  });
});
