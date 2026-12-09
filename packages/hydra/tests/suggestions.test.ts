import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDirectoryFactory } from "@r5n/cli-core/testing";
import { API_URL_ENV } from "../src/github";
import { serviceKind, serviceLabel, servicePlacement } from "../src/service/definition";
import { type HomeSnapshot, homeSuggestions, serviceFiles } from "../src/suggestions";
import type { HydraConfig, RunnerEntry } from "../src/types";
import { EXECUTABLE_MODE, runHydra, SUCCESS } from "./helpers/cli";
import { type FakeGitHub, fakeGitHub } from "./helpers/fake-github";

const URL = "https://github.com/acme/app";
const SLEEP_SECONDS = "60";
const KIND = serviceKind();
const TOOL_CALLS = "tool-calls";
const SHIM = `#!/bin/sh\necho "$(basename "$0") $*" >> "$HYDRA_TEST_ROOT/${TOOL_CALLS}"\nexit 1\n`;
const NO_SUPERVISOR = {
  command: "hydra service install --dry-run",
  reason: "nothing restarts runners after a reboot or crash",
};
const STATUS = { command: "hydra status", reason: "see the fleet" };

type Suggestion = { command: string; reason: string };

const { HYDRA_HOME: _inheritedHome, ...baseEnv } = process.env;
const sleepers: Bun.Subprocess[] = [];
const fakes: FakeGitHub[] = [];
const tempRoot = tempDirectoryFactory("hydra-suggestions-");

afterEach(async () => {
  for (const sleeper of sleepers.splice(0)) sleeper.kill();
  await Promise.all(fakes.splice(0).map((fake) => fake.stop()));
});

function livePid(): number {
  const sleeper = Bun.spawn(["sleep", SLEEP_SECONDS], { stderr: "ignore", stdout: "ignore" });
  sleepers.push(sleeper);
  return sleeper.pid;
}

function fixture() {
  const root = tempRoot();
  const home = join(root, "home");
  const user = join(root, "user");
  const bin = join(root, "bin");
  const cwd = join(root, "work");
  for (const directory of [home, user, bin, cwd]) mkdirSync(directory, { recursive: true });
  for (const tool of ["ps", "launchctl", "systemctl", "gh"])
    writeFileSync(join(bin, tool), SHIM, { mode: EXECUTABLE_MODE });
  const api = fakeGitHub(() => undefined);
  fakes.push(api);
  const config: HydraConfig = {
    alerts: { command: { argv: ["/bin/cat"] } },
    defaultProfile: "main",
    profiles: {
      main: {
        directory: join(home, "runners"),
        name: "runner",
        numberOfMachines: 1,
        os: "osx",
        provider: "github",
        url: URL,
      },
    },
    runners: [],
  };
  const save = (): void => writeFileSync(join(home, "config.json"), JSON.stringify(config));
  const runner = (
    id: string,
    options: { alive?: boolean; desired?: RunnerEntry["desired"]; registered?: boolean } = {},
  ) => {
    const directory = join(home, "runners", id);
    mkdirSync(directory, { recursive: true });
    if (options.registered !== false) writeFileSync(join(directory, ".runner"), JSON.stringify({ agentName: id }));
    if (options.alive) writeFileSync(join(directory, ".pid"), String(livePid()));
    config.runners?.push({
      createdAt: "2026-01-01T00:00:00.000Z",
      directory,
      id,
      name: id,
      profile: "main",
      provider: "github",
      url: URL,
      ...(options.desired ? { desired: options.desired } : {}),
    });
    save();
  };
  const supervisor = (alive: boolean): void => {
    mkdirSync(join(home, "supervisor"), { recursive: true });
    if (alive) writeFileSync(join(home, "supervisor/.pid"), String(livePid()));
  };
  const serviceDefinition = (): void => {
    if (!KIND) return;
    const { path } = servicePlacement(KIND, serviceLabel(home, join(user, ".hydra")), user);
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, "definition");
  };
  const help = async (argv: readonly string[] = ["--help", "--json"]) =>
    runHydra(argv, {
      cwd,
      env: {
        ...baseEnv,
        [API_URL_ENV]: api.url,
        HOME: user,
        HYDRA_HOME: home,
        HYDRA_TEST_ROOT: root,
        NO_COLOR: "1",
        PATH: `${bin}:${process.env.PATH}`,
      },
    });
  const suggestions = async (): Promise<Suggestion[]> => {
    const result = await help();
    expect(result.exitCode).toBe(SUCCESS);
    expect(existsSync(join(root, TOOL_CALLS))).toBe(false);
    expect(api.requests).toEqual([]);
    return (JSON.parse(result.stdout) as { suggestions: Suggestion[] }).suggestions;
  };
  save();
  return { api, config, cwd, help, home, root, runner, save, serviceDefinition, suggestions, supervisor, user };
}

describe("hydra --help --json suggestions", () => {
  test("an unreadable config.json suggests hydra doctor and help still exits 0", async () => {
    const f = fixture();
    writeFileSync(join(f.home, "config.json"), "{broken");

    expect(await f.suggestions()).toEqual([
      { command: "hydra doctor", reason: "config.json cannot be read; doctor names the problem and the other homes" },
    ]);
  });

  test("another home in the working directory comes first", async () => {
    const f = fixture();
    mkdirSync(join(f.cwd, ".hydra"));
    writeFileSync(join(f.cwd, ".hydra/config.json"), JSON.stringify({ profiles: {} }));

    const [first] = await f.suggestions();

    expect(first).toEqual({
      command: `hydra --home ${join(f.cwd, ".hydra")} status`,
      reason: "this directory holds another Hydra home",
    });
  });

  test("no home suggests hydra init", async () => {
    const f = fixture();
    const empty = join(f.root, "empty");
    f.config.profiles = {};
    f.save();

    const withoutProfiles = await f.suggestions();
    const { stdout } = await runHydra(["--help", "--json"], {
      cwd: f.cwd,
      env: { ...baseEnv, HOME: f.user, HYDRA_HOME: empty, PATH: `${join(f.root, "bin")}:${process.env.PATH}` },
    });

    const expected = (home: string) => [{ command: "hydra init <url>", reason: `no runner profile in ${home} yet` }];
    expect(withoutProfiles).toEqual(expected(f.home));
    expect(JSON.parse(stdout).suggestions).toEqual(expected(empty));
  });

  test("a profile short of numberOfMachines suggests start --create, naming a profile that is not the default", async () => {
    const f = fixture();
    const main = f.config.profiles.main;
    if (!main) throw new Error("Missing main profile");
    f.config.profiles.extra = { ...main, numberOfMachines: 2 };
    f.runner("runner-1", { alive: true, desired: "running" });
    f.supervisor(true);

    expect((await f.suggestions())[0]).toEqual({
      command: "hydra start extra --create",
      reason: "profile extra has 0 of 2 runners",
    });
  });

  test("a recorded runner without .runner suggests removing its record", async () => {
    const f = fixture();
    f.runner("runner-1", { desired: "stopped", registered: false });

    expect((await f.suggestions())[0]).toEqual({
      command: "hydra remove main runner-1",
      reason: "runner-1 is recorded but its directory holds no runner",
    });
  });

  test("runners never started suggest hydra start", async () => {
    const f = fixture();
    f.runner("runner-1");

    expect(await f.suggestions()).toEqual([
      { command: "hydra start", reason: "1 runner(s) of main were never started" },
    ]);
  });

  test("a wanted runner without any supervisor suggests service install --dry-run", async () => {
    const f = fixture();
    f.runner("runner-1", { alive: true, desired: "running" });

    expect(await f.suggestions()).toEqual(KIND ? [NO_SUPERVISOR] : [STATUS]);
  });

  test("a supervisor directory from cron or a process manager keeps the service hint away", async () => {
    const f = fixture();
    f.runner("runner-1", { alive: true, desired: "running" });
    f.supervisor(false);

    expect(await f.suggestions()).toEqual([STATUS]);
  });

  test.skipIf(!KIND)("a service definition without a live supervisor suggests hydra service", async () => {
    const f = fixture();
    f.runner("runner-1", { alive: true, desired: "running" });
    f.serviceDefinition();

    expect(await f.suggestions()).toEqual([
      {
        command: "hydra service",
        reason: `the service is installed but no supervisor runs; see ${f.home}/supervisor/supervisor.log`,
      },
    ]);
  });

  test("a stopped sink suggests testing it", async () => {
    const f = fixture();
    f.runner("runner-1", { alive: true, desired: "running" });
    f.supervisor(true);
    f.config.alerts = { discord: { webhookFile: "/etc/hydra/webhook" } };
    f.save();
    mkdirSync(join(f.home, "alerts"));
    writeFileSync(
      join(f.home, "alerts/queue.json"),
      JSON.stringify({
        messages: [],
        reasons: {},
        stopped: { discord: { at: 1, detail: "refused", signature: "s", status: 404 } },
        version: 2,
        windows: {},
      }),
    );

    expect(await f.suggestions()).toEqual([
      { command: "hydra alerts --test --sink discord", reason: "the discord sink stopped and alerts are queued" },
    ]);
  });

  test("a supervisor without a sink suggests a Discord webhook", async () => {
    const f = fixture();
    f.runner("runner-1", { alive: true, desired: "running" });
    f.supervisor(true);
    delete f.config.alerts;
    f.save();

    expect(await f.suggestions()).toEqual([
      { command: "hydra alerts discord --webhook-file <path>", reason: "nobody hears about restarts or crash loops" },
    ]);
  });

  test("a healthy fleet suggests hydra status, the same way every time, in text help too", async () => {
    const f = fixture();
    f.runner("runner-1", { alive: true, desired: "running" });
    f.supervisor(true);
    f.serviceDefinition();

    const first = await f.help();
    const second = await f.help();
    const text = await f.help(["--help"]);

    expect(JSON.parse(first.stdout).suggestions).toEqual([STATUS]);
    expect(first.stdout).toBe(second.stdout);
    expect(text.exitCode).toBe(SUCCESS);
    expect(text.stdout).toContain("Suggested:\n  hydra status  see the fleet\n");
  });

  test("keeps at most three suggestions", async () => {
    const f = fixture();
    mkdirSync(join(f.cwd, ".hydra"));
    writeFileSync(join(f.cwd, ".hydra/config.json"), JSON.stringify({ profiles: {} }));
    const main = f.config.profiles.main;
    if (!main) throw new Error("Missing main profile");
    f.config.profiles.main = { ...main, numberOfMachines: 3 };
    f.runner("runner-1", { registered: false });
    f.runner("runner-2");

    const suggestions = await f.suggestions();
    const text = await f.help(["--help"]);

    expect(suggestions.map(({ command }) => command)).toEqual([
      `hydra --home ${join(f.cwd, ".hydra")} status`,
      "hydra start --create",
      "hydra remove main runner-1",
    ]);
    for (const { command } of suggestions) expect(text.stdout).toContain(`  ${command}  `);
  });
});

describe("homeSuggestions", () => {
  const healthy: HomeSnapshot = {
    broken: false,
    configured: true,
    defaultProfile: "main",
    home: "/srv/hydra",
    profiles: [{ name: "main", numberOfMachines: 1 }],
    runners: [{ alive: true, desired: "running", id: "runner-1", profile: "main", registered: true }],
    serviceDefined: false,
    serviceSupported: true,
    sinks: ["discord"],
    stoppedSinks: [],
    supervisorAlive: false,
    supervisorSeen: false,
  };

  test("a broken config skips every rule after the other home", () => {
    expect(
      homeSuggestions({ ...healthy, broken: true, otherHome: "/srv/other" }).map(({ command }) => command),
    ).toEqual(["hydra doctor", "hydra --home /srv/other status"]);
  });

  test("a LaunchDaemon file counts as a service definition", () => {
    expect(homeSuggestions(healthy)).toEqual([NO_SUPERVISOR]);
    expect(homeSuggestions({ ...healthy, serviceDefined: true, supervisorAlive: true })).toEqual([STATUS]);
  });

  test("a failed read drops only its own rule", () => {
    expect(homeSuggestions({ ...healthy, serviceDefined: undefined })).toEqual([STATUS]);
    expect(homeSuggestions({ ...healthy, profiles: undefined, serviceDefined: true })).toEqual([
      expect.objectContaining({ command: "hydra service" }),
    ]);
  });

  test.skipIf(KIND !== "launchd")("on macOS the service files include the LaunchDaemon", () => {
    const label = serviceLabel("/srv/hydra", "/Users/me/.hydra");

    expect(serviceFiles("/srv/hydra", { HOME: "/Users/me" })).toContain(`/Library/LaunchDaemons/${label}.plist`);
  });
});
