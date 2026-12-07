import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { serviceKind } from "../src/service/definition";
import type { DesiredState } from "../src/types";
import {
  addDownload,
  addRunner,
  cleanupFleets,
  EXECUTABLE_MODE,
  FAILURE,
  type Fleet,
  fixture,
  run,
  SUCCESS,
  USAGE,
} from "./helpers/runner-fleet";

const KIND = serviceKind();
const LOOPING_RUN = "#!/bin/sh\nwhile true; do sleep 1; done\n";
const CALLS = "service-calls.log";
const UNLOADED = "FAKE_SERVICE_UNLOADED";
const SHIM = `#!/bin/sh
echo "$(basename "$0") $*" >> "$HYDRA_TEST_ROOT/${CALLS}"
case "$*" in
  *print*|*is-active*) [ -n "$${UNLOADED}" ] && exit 1 ;;
esac
exit 0
`;
const spawned: number[] = [];

function shims(f: Fleet): void {
  for (const name of ["launchctl", "systemctl"]) writeFileSync(join(f.bin, name), SHIM, { mode: EXECUTABLE_MODE });
}

function runner(f: Fleet, id: string, desired?: DesiredState): void {
  const directory = addRunner(f, id);
  writeFileSync(join(directory, "run.sh"), LOOPING_RUN, { mode: EXECUTABLE_MODE });
  const entry = f.config.runners?.find((candidate) => candidate.id === id);
  if (entry && desired) entry.desired = desired;
  writeFileSync(f.configPath, JSON.stringify(f.config));
}

function forgetDesiredState(f: Fleet): void {
  const config = JSON.parse(readFileSync(f.configPath, "utf8"));
  for (const entry of config.runners) delete entry.desired;
  writeFileSync(f.configPath, JSON.stringify(config));
}

function calls(f: Fleet): string[] {
  const path = join(f.root, CALLS);
  return existsSync(path) ? readFileSync(path, "utf8").trim().split("\n") : [];
}

function definitionPath(f: Fleet, label: string): string {
  const directory = KIND === "launchd" ? "Library/LaunchAgents" : ".config/systemd/user";
  return join(f.root, "user", directory, `${label}${KIND === "launchd" ? ".plist" : ".service"}`);
}

afterEach(async () => {
  for (const pid of spawned.splice(0)) {
    try {
      process.kill(-pid, "SIGKILL");
    } catch {
      // The runner is already gone.
    }
  }
  await cleanupFleets();
});

describe.skipIf(!KIND)("hydra service", () => {
  test("print shows the definition for this home without touching the system", async () => {
    const f = fixture();
    shims(f);

    const result = await run(f, ["service", "print", "--json"]);
    const document = JSON.parse(result.stdout);

    expect(result.exitCode).toBe(SUCCESS);
    expect(document.kind).toBe(KIND);
    expect(document.label).toMatch(/^org\.r5nlabs\.hydra\.[0-9a-f]{8}$/);
    expect(document.path).toBe(definitionPath(f, document.label));
    expect(document.content).toContain("supervise");
    expect(document.content).toContain(join(f.root, ".hydra"));
    expect(existsSync(document.path)).toBe(false);
    expect(calls(f)).toEqual([]);
  });

  test("print --daemon is a macOS-only flag", async () => {
    const f = fixture();

    const result = await run(f, ["service", "print", "--daemon"]);

    if (KIND === "launchd") {
      expect(result.exitCode).toBe(SUCCESS);
      expect(result.stdout).toContain("<key>UserName</key>");
      return;
    }
    expect(result.exitCode).toBe(FAILURE);
    expect(result.output).toContain("--daemon prints a macOS LaunchDaemon");
  });

  test("install --dry-run writes nothing and loads nothing", async () => {
    const f = fixture();
    shims(f);

    const result = await run(f, ["service", "install", "--dry-run", "--json"]);
    const document = JSON.parse(result.stdout);

    expect(result.exitCode).toBe(SUCCESS);
    expect(document).toMatchObject({ dryRun: true, installed: false });
    expect(existsSync(document.path)).toBe(false);
    expect(calls(f)).toEqual([]);
  });

  test("install without --yes outside a terminal refuses instead of asking", async () => {
    const f = fixture();
    shims(f);

    const result = await run(f, ["service", "install"]);

    expect(result.exitCode).not.toBe(SUCCESS);
    expect(existsSync(definitionPath(f, "org.r5nlabs.hydra"))).toBe(false);
    expect(calls(f)).toEqual([]);
  });

  test("install --yes writes the definition, adopts the runners that are running and loads the service", async () => {
    const f = fixture();
    addDownload(f.root);
    shims(f);
    runner(f, "runner-1");
    runner(f, "runner-2");
    const started = await run(f, ["start", "default", "runner-1"]);
    expect(started.exitCode).toBe(SUCCESS);
    const pid = Number(readFileSync(join(f.root, "runners/runner-1/.pid"), "utf8"));
    spawned.push(pid);
    forgetDesiredState(f);

    const result = await run(f, ["service", "install", "--yes", "--json"]);
    const document = JSON.parse(result.stdout);
    const config = JSON.parse(readFileSync(f.configPath, "utf8"));

    expect(result.exitCode).toBe(SUCCESS);
    expect(document).toMatchObject({ adopted: [{ id: "runner-1", profile: "default" }], installed: true });
    expect(readFileSync(document.path, "utf8")).toContain("supervise");
    expect(config.runners.find((entry: { id: string }) => entry.id === "runner-1").desired).toBe("running");
    expect(config.runners.find((entry: { id: string }) => entry.id === "runner-2").desired).toBeUndefined();
    const log = calls(f).join("\n");
    expect(log).toContain(KIND === "launchd" ? "launchctl bootstrap" : "systemctl --user enable --now");
  });

  test("install replaces an older definition of the same service", async () => {
    const f = fixture();
    addDownload(f.root);
    shims(f);
    runner(f, "runner-1");
    const first = JSON.parse((await run(f, ["service", "install", "--yes", "--json"])).stdout);
    writeFileSync(first.path, "stale");

    const second = await run(f, ["service", "install", "--yes", "--json"]);

    expect(second.exitCode).toBe(SUCCESS);
    expect(readFileSync(first.path, "utf8")).toContain("supervise");
  });

  test("uninstall --yes unloads and removes the definition", async () => {
    const f = fixture();
    addDownload(f.root);
    shims(f);
    runner(f, "runner-1");
    const installed = JSON.parse((await run(f, ["service", "install", "--yes", "--json"])).stdout);

    const result = await run(f, ["service", "uninstall", "--yes", "--json"]);

    expect(result.exitCode).toBe(SUCCESS);
    expect(JSON.parse(result.stdout)).toMatchObject({ removed: true });
    expect(existsSync(installed.path)).toBe(false);
    expect(calls(f).join("\n")).toContain(KIND === "launchd" ? "launchctl bootout" : "systemctl --user disable --now");
  });

  test("uninstall says so when nothing is installed", async () => {
    const f = fixture();
    shims(f);

    const result = await run(f, ["service", "uninstall", "--yes", "--json"], { [UNLOADED]: "1" });

    expect(result.exitCode).toBe(SUCCESS);
    expect(JSON.parse(result.stdout)).toMatchObject({ removed: false });
  });

  test("status reports the service, the supervisor and the wanted runners that are down", async () => {
    const f = fixture();
    addDownload(f.root);
    shims(f);
    runner(f, "runner-1", "running");
    runner(f, "runner-2", "stopped");
    runner(f, "runner-3");

    const result = await run(f, ["service", "status", "--json"], { [UNLOADED]: "1" });
    const document = JSON.parse(result.stdout);

    expect(result.exitCode).toBe(SUCCESS);
    expect(document).toMatchObject({
      installed: false,
      loaded: false,
      runners: { down: ["default/runner-1"], stopped: 1, undecided: 1, up: 0 },
      supervisor: { running: false },
    });
  });

  test("status needs profiles like the other commands", async () => {
    const f = fixture();
    f.config.profiles = {};
    mkdirSync(join(f.root, ".hydra"), { recursive: true });
    writeFileSync(f.configPath, JSON.stringify(f.config));

    const result = await run(f, ["service", "status"]);

    expect(result.exitCode).toBe(FAILURE);
    expect(result.output).toContain("No profiles configured");
  });

  test("an unknown subcommand is a usage error", async () => {
    const f = fixture();

    const result = await run(f, ["service", "enable"]);

    expect(result.exitCode).toBe(USAGE);
  });
});
