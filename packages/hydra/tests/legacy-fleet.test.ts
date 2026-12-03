import { afterEach, describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Subprocess } from "bun";
import type { HydraConfig, Profile, RunnerEntry } from "../src/types";
import { runHydra } from "./helpers/cli";
import { type FakeGitHub, fakeGitHub } from "./helpers/fake-github";

type FakeGroup = { allows_public_repositories?: boolean; default?: boolean; visibility?: string };

type FakeOptions = {
  busyReads?: number;
  evictOnRead?: number;
  group?: FakeGroup;
  members?: number[];
  online?: number[];
  registered?: number[];
  renamed?: number[];
  repositories?: number;
};

type Fixture = ReturnType<typeof fixture>;

const GH_TOKEN = "gh-login-token";
const EXECUTABLE_MODE = 0o755;
const READ_ONLY_MODE = 0o500;
const ROOT_UID = 0;
const IDLE_SECONDS = "300";
const NO_CONTENT = 204;
const CREATED = 201;
const NOT_FOUND = 404;
const SUCCESS = 0;
const DRAIN_GROUP_ID = 7;
const DEFAULT_GROUP_ID = 1;
const START_TIMEOUT_MS = 10_000;
const POLL_MS = 20;
const SHARED_VERSION = "2.330.0";
const UPDATED_VERSION = "2.331.0";
const ORG = "/orgs/acme/actions";
const NAMES: Record<number, string> = {
  11: "runner-1",
  12: "runner-2",
  13: "runner-30",
  14: "runner-4",
  15: "runner-5",
  21: "build-1",
};
const roots: string[] = [];
const fakes: FakeGitHub[] = [];
const started: string[] = [];
const spawned: Pick<Subprocess, "kill">[] = [];
const OPEN_GROUPS: [FakeGroup, string][] = [
  [{ default: true }, "it is the default group, which every repository may use"],
  [{ visibility: "all" }, "its visibility is all, not selected"],
  [{ allows_public_repositories: true }, "it allows public repositories"],
];

function fakeApi({
  busyReads = 0,
  evictOnRead,
  group = {},
  members,
  online = [11, 12, 15, 21],
  registered = [11, 12, 13, 14, 15, 21],
  renamed = [],
  repositories = 0,
}: FakeOptions) {
  const listed = new Set(registered);
  let drained = members === undefined ? undefined : new Set(members);
  let groupReads = 0;
  const runner = (id: number) => ({
    busy: groupReads <= busyReads && busyReads > 0 && drained?.has(id) === true,
    id,
    labels: [],
    name: NAMES[id],
    os: "macOS",
    status: online.includes(id) ? "online" : "offline",
  });
  const groups = () => [
    { allows_public_repositories: false, default: true, id: DEFAULT_GROUP_ID, name: "Default", visibility: "all" },
    ...(drained
      ? [
          {
            allows_public_repositories: false,
            default: false,
            id: DRAIN_GROUP_ID,
            name: "hydra-drain",
            visibility: "selected",
            ...group,
          },
        ]
      : []),
  ];

  const api = fakeGitHub(async (request, url) => {
    if (request.headers.get("authorization") !== `Bearer ${GH_TOKEN}`) {
      return Response.json({ message: "Bad credentials" }, { status: 401 });
    }
    const path = url.pathname;
    const method = request.method;
    if (path === `${ORG}/runners` && method === "GET") {
      return Response.json({ runners: [...listed].map(runner), total_count: listed.size });
    }
    const id = Number(path.match(/^\/orgs\/acme\/actions\/runners\/(\d+)$/)?.[1]);
    if (id) {
      if (!listed.has(id)) return Response.json({ message: "Not Found" }, { status: NOT_FOUND });
      if (method === "GET") {
        return Response.json({ ...runner(id), ...(renamed.includes(id) ? { name: `${NAMES[id]}-renamed` } : {}) });
      }
      if (method !== "DELETE") return undefined;
      listed.delete(id);
      return new Response(null, { status: NO_CONTENT });
    }
    if (path === `${ORG}/runner-groups` && method === "GET") {
      return Response.json({ runner_groups: groups(), total_count: groups().length });
    }
    if (path === `${ORG}/runner-groups` && method === "POST") {
      const body = (await request.json()) as { name: string; selected_repository_ids: number[]; visibility: string };
      if (body.visibility !== "selected" || body.selected_repository_ids.length > 0) return undefined;
      drained = new Set();
      return Response.json(
        {
          allows_public_repositories: false,
          default: false,
          id: DRAIN_GROUP_ID,
          name: body.name,
          visibility: "selected",
        },
        { status: CREATED },
      );
    }
    if (path === `${ORG}/runner-groups/${DRAIN_GROUP_ID}/repositories`) {
      const list = Array.from({ length: repositories }, (_, index) => ({ id: index + 1, name: `repo-${index + 1}` }));
      return Response.json({ repositories: list, total_count: list.length });
    }
    if (path === `${ORG}/runner-groups/${DRAIN_GROUP_ID}/runners` && method === "GET") {
      groupReads++;
      if (evictOnRead !== undefined && groupReads >= evictOnRead) drained?.clear();
      const inGroup = [...(drained ?? [])].filter((member) => listed.has(member)).map(runner);
      return Response.json({ runners: inGroup, total_count: inGroup.length });
    }
    const moved = Number(path.match(/^\/orgs\/acme\/actions\/runner-groups\/7\/runners\/(\d+)$/)?.[1]);
    if (moved && method === "PUT" && listed.has(moved)) {
      drained?.add(moved);
      return new Response(null, { status: NO_CONTENT });
    }
    return undefined;
  });
  fakes.push(api);
  return api;
}

function script(path: string, source: string) {
  writeFileSync(path, source, { mode: EXECUTABLE_MODE });
}

function runnerBinaries(directory: string) {
  script(
    join(directory, "Runner.Listener"),
    `#!/bin/sh
root="$(cd -P "$(dirname "$0")/.." && pwd)"
if [ -f "$root/_diag/job" ]; then "$root/bin/Runner.Worker" spawnclient & fi
touch "$root/_diag/listening"
while true; do sleep 1; done
`,
  );
  script(join(directory, "Runner.Worker"), "#!/bin/sh\nwhile true; do sleep 1; done\n");
}

function addRunnerDirectory(root: string, id: string, agentId: number, layout: "self-updated" | "shared") {
  const directory = join(root, "runners", id);
  mkdirSync(join(directory, "_diag"), { recursive: true });
  mkdirSync(join(directory, "_work/example"), { recursive: true });
  if (layout === "shared") {
    mkdirSync(join(directory, "bin"));
    runnerBinaries(join(directory, "bin"));
    symlinkSync(join(root, ".hydra/shared/github", SHARED_VERSION, "externals"), join(directory, "externals"));
  } else {
    mkdirSync(join(directory, `bin.${UPDATED_VERSION}`));
    mkdirSync(join(directory, `externals.${UPDATED_VERSION}`));
    runnerBinaries(join(directory, `bin.${UPDATED_VERSION}`));
    symlinkSync(`bin.${UPDATED_VERSION}`, join(directory, "bin"));
    symlinkSync(`externals.${UPDATED_VERSION}`, join(directory, "externals"));
  }
  script(
    join(directory, "run.sh"),
    '#!/bin/bash\nDIR="$(cd -P "$(dirname "$0")" && pwd)"\n"$DIR/bin/Runner.Listener" run\n',
  );
  script(join(directory, "config.sh"), "#!/bin/sh\nexit 1\n");
  const registration = {
    agentId,
    agentName: NAMES[agentId],
    gitHubUrl: "https://github.com/acme",
    ...(layout === "shared" ? { disableUpdate: true } : {}),
  };
  writeFileSync(join(directory, ".runner"), JSON.stringify(registration));
  writeFileSync(join(directory, ".credentials_rsaparams"), "{}", { mode: 0o600 });
  return directory;
}

function fixture(options: FakeOptions = {}) {
  const root = mkdtempSync(join(tmpdir(), "hydra-legacy-"));
  roots.push(root);
  const bin = join(root, "bin");
  mkdirSync(bin);
  mkdirSync(join(root, "user"));
  mkdirSync(join(root, ".hydra/shared/github", SHARED_VERSION, "externals"), { recursive: true });
  script(
    join(bin, "gh"),
    `#!/bin/sh\nif [ "$*" = "auth token --hostname github.com" ]; then echo ${GH_TOKEN}; else exit 1; fi\n`,
  );

  const profile: Profile = {
    directory: join(root, "runners"),
    name: "runner",
    numberOfMachines: 5,
    os: "osx",
    overwrite: false,
    provider: "github",
    run: false,
    url: "https://github.com/acme",
  };
  const directories = {
    "runner-1": addRunnerDirectory(root, "runner-1", 11, "shared"),
    "runner-2": addRunnerDirectory(root, "runner-2", 12, "self-updated"),
    "runner-3": addRunnerDirectory(root, "runner-3", 13, "shared"),
    "runner-4": addRunnerDirectory(root, "runner-4", 14, "shared"),
    "runner-5": addRunnerDirectory(root, "runner-5", 15, "shared"),
  };
  const runners: RunnerEntry[] = ["runner-1", "runner-2", "runner-3", "runner-5"].map((id) => ({
    createdAt: new Date().toISOString(),
    directory: join(profile.directory, id),
    id,
    name: id,
    profile: "default",
    provider: "github",
    url: profile.url,
  }));
  const configPath = join(root, ".hydra/config.json");
  const config: HydraConfig = { defaultProfile: "default", profiles: { default: profile }, runners };
  writeFileSync(configPath, JSON.stringify(config));

  return { api: fakeApi(options), bin, configPath, directories, root };
}

async function run(f: Fixture, args: readonly string[], env: Record<string, string> = {}) {
  return runHydra(args, {
    cwd: f.root,
    env: {
      ...process.env,
      HOME: join(f.root, "user"),
      HYDRA_GITHUB_API_URL: f.api.url,
      HYDRA_HOME: join(f.root, ".hydra"),
      PATH: `${f.bin}:${process.env.PATH}`,
      ...env,
    },
  });
}

async function waitForListener(directory: string) {
  const deadline = Date.now() + START_TIMEOUT_MS;
  while (!existsSync(join(directory, "_diag/listening"))) {
    if (Date.now() >= deadline) throw new Error(`Runner fixture ${directory} did not start`);
    await Bun.sleep(POLL_MS);
  }
}

async function start(f: Fixture, id: keyof Fixture["directories"], job = false) {
  const directory = f.directories[id];
  started.push(directory);
  if (job) writeFileSync(join(directory, "_diag/job"), "");
  const result = await run(f, ["legacy", "start", "default", id]);
  expect(result.exitCode).toBe(SUCCESS);
  await waitForListener(directory);
  return Number(readFileSync(join(directory, ".pid"), "utf8"));
}

function spawnIdle(): number {
  const idle = Bun.spawn(["sleep", IDLE_SECONDS], { stderr: "ignore", stdout: "ignore" });
  spawned.push(idle);
  return idle.pid;
}

async function startListenerOutsideHydra(directory: string): Promise<number> {
  const listener = Bun.spawn([join(directory, "bin/Runner.Listener"), "run"], { stderr: "ignore", stdout: "ignore" });
  spawned.push(listener);
  await waitForListener(directory);
  return listener.pid;
}

function recordRunner(f: Fixture, entry: Pick<RunnerEntry, "directory" | "id">) {
  const config = JSON.parse(readFileSync(f.configPath, "utf8")) as HydraConfig;
  const runners = config.runners ?? [];
  const recorded = { ...(runners[0] as RunnerEntry), ...entry, name: entry.id };
  writeFileSync(f.configPath, JSON.stringify({ ...config, runners: [...runners, recorded] }));
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function calls(api: FakeGitHub, ...methods: string[]): string[] {
  return api.requests
    .filter((request) => methods.includes(request.method))
    .map(({ method, path }) => `${method} ${path}`);
}

afterEach(async () => {
  for (const proc of spawned.splice(0)) proc.kill("SIGKILL");
  for (const directory of started.splice(0)) {
    const pid = Number(existsSync(join(directory, ".pid")) ? readFileSync(join(directory, ".pid"), "utf8") : 0);
    if (pid > 1 && alive(pid)) process.kill(-pid, "SIGKILL");
  }
  await Promise.all(fakes.splice(0).map((fake) => fake.stop()));
  for (const root of roots.splice(0)) rmSync(root, { force: true, recursive: true });
});

describe("hydra legacy", () => {
  test("inventory lists each runner's process, GitHub state and layout, and what it leaves alone", async () => {
    const f = fixture({ members: [12] });
    const pid = await start(f, "runner-1");

    const result = await run(f, ["legacy", "inventory"]);

    expect(result.exitCode).toBe(SUCCESS);
    for (const line of [
      `  runner-1  running, pid ${pid} · online, idle · id 11 · shared ${SHARED_VERSION}\n`,
      `  runner-2  stopped · online, idle · id 12 · drained · self-updated ${UPDATED_VERSION}, updates itself\n`,
      `  runner-3  stopped · offline, idle · id 13 · shared ${SHARED_VERSION} · left alone: it is registered as runner-30, not as runner-3\n`,
      `  runner-4  stopped · offline, idle · id 14 · shared ${SHARED_VERSION} · left alone: config.json does not record it\n`,
      "5 runner(s), 3 provably this home's, 1 running, 0 busy, 1 drained into hydra-drain, 1 self-updated, 2 left alone",
    ]) {
      expect(result.output).toContain(line);
    }
    expect(f.api.requests.every((request) => request.method === "GET")).toBe(true);
  });

  test("drain moves only this home's registered runners into a closed group it creates", async () => {
    const f = fixture();

    const preview = await run(f, ["legacy", "drain", "--dry-run"]);
    expect(preview.exitCode).toBe(SUCCESS);
    expect(preview.output).toContain("  would move runner-1 · id 11 · idle\n");
    expect(preview.output).toContain("  would create hydra-drain\n");
    expect(preview.output).toContain("  leave runner-3 · it is registered as runner-30, not as runner-3\n");
    expect(preview.output).toContain(
      "Would move 3 runner(s) into hydra-drain. Run hydra legacy drain --yes to move them.",
    );
    expect(calls(f.api, "POST", "PUT", "DELETE")).toEqual([]);

    const result = await run(f, ["legacy", "drain", "--yes"]);

    expect(result.exitCode).toBe(SUCCESS);
    expect(result.output).toContain("Drained 3 runner(s).");
    expect(calls(f.api, "POST", "PUT", "DELETE")).toEqual([
      `POST ${ORG}/runner-groups`,
      `PUT ${ORG}/runner-groups/7/runners/11`,
      `PUT ${ORG}/runner-groups/7/runners/12`,
      `PUT ${ORG}/runner-groups/7/runners/15`,
    ]);
    const created = JSON.parse(f.api.requests.find((request) => request.method === "POST")?.body ?? "{}");
    expect(created).toEqual({
      allows_public_repositories: false,
      name: "hydra-drain",
      selected_repository_ids: [],
      visibility: "selected",
    });

    const again = await run(f, ["legacy", "drain", "--yes"]);
    expect(again.exitCode).toBe(SUCCESS);
    expect(again.output).toContain("  drained runner-1 · already in hydra-drain\n");
    expect(again.output).toContain("Nothing to drain.");
    expect(calls(f.api, "POST", "PUT")).toHaveLength(4);
  });

  test("drain refuses a group that a repository may use", async () => {
    const f = fixture({ members: [], repositories: 1 });

    const result = await run(f, ["legacy", "drain", "--yes"]);

    expect(result.exitCode).not.toBe(SUCCESS);
    expect(result.output).toContain("The runner group hydra-drain of acme is not closed: 1 repository(ies) may use it");
    expect(calls(f.api, "POST", "PUT", "DELETE")).toEqual([]);
  });

  test("stop stops a drained idle runner and never a runner that is busy or still takes jobs", async () => {
    const f = fixture({ members: [11, 12] });
    const idle = await start(f, "runner-1");
    const busy = await start(f, "runner-2", true);
    const undrained = await start(f, "runner-5");

    const result = await run(f, ["legacy", "stop", "--yes"]);

    expect(result.exitCode).not.toBe(SUCCESS);
    expect(result.output).toContain("runner-1 · stopped\n");
    expect(result.output).toContain("runner-2 · still busy, left running\n");
    expect(result.output).toContain("  leave runner-5 · not in hydra-drain; run hydra legacy drain first\n");
    expect(result.output).toContain("2 runner(s) are still running");
    expect(alive(idle)).toBe(false);
    expect(existsSync(join(f.directories["runner-1"], ".pid"))).toBe(false);
    expect(alive(busy)).toBe(true);
    expect(alive(undrained)).toBe(true);
    expect(calls(f.api, "POST", "PUT", "DELETE")).toEqual([]);
  });

  test("stop --json reports the planned, stopped, busy and left runners as one document", async () => {
    const f = fixture({ members: [11, 12] });
    await start(f, "runner-1");
    await start(f, "runner-2", true);
    await start(f, "runner-5");

    const preview = await run(f, ["legacy", "stop", "--json", "--dry-run"]);

    expect(preview.exitCode).toBe(SUCCESS);
    expect(JSON.parse(preview.stdout)).toEqual({
      busy: [],
      dryRun: true,
      left: ["runner-5"],
      planned: ["runner-1", "runner-2"],
      stopped: [],
    });

    const result = await run(f, ["legacy", "stop", "--json", "--yes"]);

    expect(result.exitCode).not.toBe(SUCCESS);
    expect(JSON.parse(result.stdout)).toEqual({
      busy: ["runner-2"],
      dryRun: false,
      left: ["runner-5"],
      planned: ["runner-1", "runner-2"],
      stopped: ["runner-1"],
    });
    expect(result.output).toContain("2 runner(s) are still running");
  });

  test("stop --wait stops a busy runner once GitHub reports its job finished", async () => {
    const f = fixture({ busyReads: 2, members: [11] });
    const pid = await start(f, "runner-1");

    const result = await run(f, ["legacy", "stop", "--yes", "--wait", "--interval", "1"]);

    expect(result.exitCode).toBe(SUCCESS);
    expect(result.output).toContain("Waiting for 1 busy runner(s)...");
    expect(result.output).toContain("runner-1 · stopped\n");
    expect(alive(pid)).toBe(false);
    const reads = calls(f.api, "GET").filter(
      (call) => call.includes("/runners/11") || call.includes("groups/7/runners"),
    );
    expect(reads.at(-1)).toBe(`GET ${ORG}/runners/11`);
  });

  test("deregister deletes only stopped runners of this home, by id, after reading each again", async () => {
    const f = fixture({ online: [11, 21] });
    await start(f, "runner-1");

    const preview = await run(f, ["legacy", "deregister", "--dry-run"]);
    expect(preview.exitCode).toBe(SUCCESS);
    expect(preview.output).toContain("  would deregister runner-2 · id 12 · offline\n");
    expect(preview.output).toContain("Would deregister 2 runner(s). Run hydra legacy deregister --yes to do it.");
    expect(calls(f.api, "DELETE")).toEqual([]);

    const result = await run(f, ["legacy", "deregister", "--yes"]);

    expect(result.exitCode).toBe(SUCCESS);
    expect(result.output).toMatch(/ {2}leave runner-1 · running, pid \d+; run hydra legacy stop first\n/);
    expect(result.output).toContain("Deregistered 2 of 2 runner(s).");
    expect(calls(f.api, "DELETE")).toEqual([`DELETE ${ORG}/runners/12`, `DELETE ${ORG}/runners/15`]);
    expect(calls(f.api, "GET", "DELETE").filter((call) => /\/runners\/\d+$/.test(call))).toEqual([
      `GET ${ORG}/runners/12`,
      `DELETE ${ORG}/runners/12`,
      `GET ${ORG}/runners/15`,
      `DELETE ${ORG}/runners/15`,
    ]);
  });

  test("wipe deletes a stopped, deregistered runner's own entries and record, and stops at unexpected entries", async () => {
    const f = fixture({ registered: [12, 13, 14, 21] });
    const wiped = f.directories["runner-1"];
    writeFileSync(join(wiped, "notes.txt"), "kept by the operator");

    const blocked = await run(f, ["legacy", "wipe", "--yes"]);
    expect(blocked.exitCode).not.toBe(SUCCESS);
    expect(blocked.output).toContain("  runner-1: notes.txt");
    expect(blocked.output).toContain("Not wiping: a runner directory holds entries a 0.x runner does not create");
    expect(existsSync(join(wiped, ".runner"))).toBe(true);

    rmSync(join(wiped, "notes.txt"));
    const preview = await run(f, ["legacy", "wipe", "--dry-run"]);
    expect(preview.exitCode).toBe(SUCCESS);
    expect(preview.output).toContain("Would wipe 2 runner(s). Run hydra legacy wipe --yes to do it.");
    expect(existsSync(wiped)).toBe(true);
    const result = await run(f, ["legacy", "wipe", "--yes"]);

    expect(result.exitCode).toBe(SUCCESS);
    expect(result.output).toContain(
      "  leave runner-2 · registered on GitHub as id 12; run hydra legacy deregister first\n",
    );
    expect(result.output).toContain("Wiped 2 of 2 runner(s).");
    expect(existsSync(wiped)).toBe(false);
    expect(existsSync(f.directories["runner-5"])).toBe(false);
    expect(existsSync(f.directories["runner-2"])).toBe(true);
    expect(existsSync(f.directories["runner-3"])).toBe(true);
    expect(existsSync(f.directories["runner-4"])).toBe(true);
    expect(existsSync(join(f.root, ".hydra/shared/github", SHARED_VERSION, "externals"))).toBe(true);
    const config = JSON.parse(readFileSync(f.configPath, "utf8")) as HydraConfig;
    expect(config.runners?.map((entry) => entry.id)).toEqual(["runner-2", "runner-3"]);
    expect(calls(f.api, "DELETE", "PUT", "POST")).toEqual([]);
  });

  test.each(OPEN_GROUPS)("drain refuses a drain group shaped %j", async (group, problem) => {
    const f = fixture({ group, members: [] });

    const result = await run(f, ["legacy", "drain", "--yes"]);

    expect(result.exitCode).not.toBe(SUCCESS);
    expect(result.output).toContain(`The runner group hydra-drain of acme is not closed: ${problem}`);
    expect(calls(f.api, "POST", "PUT", "DELETE")).toEqual([]);
  });

  test("stop, deregister and wipe leave alone runners whose processes Hydra cannot prove", async () => {
    const f = fixture({ members: [11, 12], registered: [11, 12, 13, 14, 21] });
    const foreign = spawnIdle();
    writeFileSync(join(f.directories["runner-1"], ".pid"), String(foreign));
    const outsider = await startListenerOutsideHydra(f.directories["runner-1"]);
    const stale = spawnIdle();
    writeFileSync(join(f.directories["runner-2"], ".pid"), String(stale));
    const unrecorded = await startListenerOutsideHydra(f.directories["runner-5"]);
    const staleText = `stale .pid: pid ${stale} runs no runner from its directory; delete its .pid file once you have checked that pid ${stale} is not this runner`;
    const unprovenHint = "Hydra signals only a process group it can prove, so stop those processes by hand";

    const stop = await run(f, ["legacy", "stop", "--yes"]);

    expect(stop.exitCode).not.toBe(SUCCESS);
    expect(stop.output).toContain(`  leave runner-1 · running outside Hydra's record, pid ${foreign}, ${outsider}\n`);
    expect(stop.output).toContain(`  leave runner-2 · ${staleText}\n`);
    expect(stop.output).toContain(`  leave runner-5 · running outside Hydra's record, pid ${unrecorded}\n`);
    expect(stop.output).toContain("2 runner(s) are still running");

    const deregister = await run(f, ["legacy", "deregister", "--yes"]);

    expect(deregister.exitCode).toBe(SUCCESS);
    expect(deregister.output).toContain(
      `  leave runner-1 · running outside Hydra's record, pid ${foreign}, ${outsider}; ${unprovenHint}\n`,
    );
    expect(deregister.output).toContain(`  leave runner-2 · ${staleText}\n`);
    expect(deregister.output).toContain("Nothing to deregister.");

    const wipe = await run(f, ["legacy", "wipe", "--yes"]);

    expect(wipe.exitCode).toBe(SUCCESS);
    expect(wipe.output).toContain(
      `  leave runner-5 · running outside Hydra's record, pid ${unrecorded}; ${unprovenHint}\n`,
    );
    expect(wipe.output).toContain("Nothing to wipe.");
    for (const pid of [foreign, outsider, stale, unrecorded]) expect(alive(pid)).toBe(true);
    for (const directory of Object.values(f.directories)) expect(existsSync(join(directory, ".runner"))).toBe(true);
    expect(calls(f.api, "POST", "PUT", "DELETE")).toEqual([]);
  });

  test("every step leaves alone a runner of another organisation, behind a symbolic link or outside its profile", async () => {
    const f = fixture({ online: [] });
    const elsewhere = join(f.root, "elsewhere");
    mkdirSync(elsewhere);
    renameSync(f.directories["runner-2"], join(elsewhere, "runner-2"));
    symlinkSync(join(elsewhere, "runner-2"), f.directories["runner-2"]);
    writeFileSync(
      join(f.directories["runner-5"], ".runner"),
      JSON.stringify({
        agentId: 15,
        agentName: "runner-5",
        disableUpdate: true,
        gitHubUrl: "https://github.com/other",
      }),
    );
    writeFileSync(
      join(f.root, ".runner"),
      JSON.stringify({ agentId: 19, agentName: "runner-9", disableUpdate: true, gitHubUrl: "https://github.com/acme" }),
    );
    recordRunner(f, { directory: `${join(f.root, "runners")}/..`, id: "runner-9" });
    const left = [
      "  leave runner-2 · its directory is a symbolic link or not a directory\n",
      "  leave runner-5 · its .runner file names another organisation or repository\n",
      "  leave runner-9 · its directory is not in its profile's directory\n",
    ];

    for (const step of ["drain", "deregister", "wipe"]) {
      const result = await run(f, ["legacy", step, "--yes"]);
      expect(result.exitCode).toBe(SUCCESS);
      for (const line of left) expect(result.output).toContain(line);
    }

    expect(calls(f.api, "POST", "PUT", "DELETE")).toEqual([
      `POST ${ORG}/runner-groups`,
      `PUT ${ORG}/runner-groups/7/runners/11`,
      `DELETE ${ORG}/runners/11`,
    ]);
    expect(existsSync(f.directories["runner-1"])).toBe(false);
    expect(existsSync(join(elsewhere, "runner-2", ".runner"))).toBe(true);
    expect(existsSync(join(f.directories["runner-5"], ".runner"))).toBe(true);
    expect(existsSync(join(f.root, ".runner"))).toBe(true);
    const config = JSON.parse(readFileSync(f.configPath, "utf8")) as HydraConfig;
    expect(config.runners?.map((entry) => entry.id)).toEqual(["runner-2", "runner-3", "runner-5", "runner-9"]);
  });

  test("stop leaves a runner running when GitHub lists its id under another name by the last check", async () => {
    const f = fixture({ members: [11], renamed: [11] });
    const pid = await start(f, "runner-1");

    const result = await run(f, ["legacy", "stop", "--yes"]);

    expect(result.exitCode).not.toBe(SUCCESS);
    expect(result.output).toContain("runner-1 · left running: GitHub no longer lists it under this id and name\n");
    expect(alive(pid)).toBe(true);
  });

  test("stop leaves a runner running once it is no longer in the drain group", async () => {
    const f = fixture({ evictOnRead: 2, members: [11] });
    const pid = await start(f, "runner-1");

    const result = await run(f, ["legacy", "stop", "--yes"]);

    expect(result.exitCode).not.toBe(SUCCESS);
    expect(result.output).toContain("runner-1 · left running: it is no longer in the drain group\n");
    expect(alive(pid)).toBe(true);
  });

  test.skipIf(process.getuid?.() === ROOT_UID)(
    "wipe deletes .runner last, so a failed wipe runs again, and drops a record whose directory is gone",
    async () => {
      const f = fixture({ registered: [12, 13, 14, 21] });
      const locked = join(f.directories["runner-1"], "_work/example");
      writeFileSync(join(locked, "output.log"), "job output");
      chmodSync(locked, READ_ONLY_MODE);
      const failed = await run(f, ["legacy", "wipe", "--yes"]).finally(() => chmodSync(locked, EXECUTABLE_MODE));

      expect(failed.exitCode).not.toBe(SUCCESS);
      expect(failed.output).toContain(`Cannot wipe runner-1 in ${f.directories["runner-1"]}: `);
      expect(failed.output).toContain("Its .runner file is kept; fix the cause, then run hydra legacy wipe again");
      expect(existsSync(join(f.directories["runner-1"], ".runner"))).toBe(true);
      expect(existsSync(f.directories["runner-5"])).toBe(true);

      rmSync(f.directories["runner-2"], { force: true, recursive: true });
      rmSync(f.directories["runner-5"], { force: true, recursive: true });
      const result = await run(f, ["legacy", "wipe", "--yes"]);

      expect(result.exitCode).toBe(SUCCESS);
      expect(result.output).toContain(
        "  leave runner-2 · its directory is missing but GitHub lists id 12; run hydra legacy reconcile\n",
      );
      expect(result.output).toContain("  drop runner-5 · its directory is missing, so only its record is left\n");
      expect(result.output).toContain("runner-5 · record dropped\n");
      expect(result.output).toContain("Wiped 2 of 2 runner(s).");
      expect(existsSync(f.directories["runner-1"])).toBe(false);
      const config = JSON.parse(readFileSync(f.configPath, "utf8")) as HydraConfig;
      expect(config.runners?.map((entry) => entry.id)).toEqual(["runner-2", "runner-3"]);
    },
  );
});
