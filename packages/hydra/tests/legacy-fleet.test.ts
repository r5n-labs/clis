import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { HydraConfig, Profile, RunnerEntry } from "../src/types";
import { type FakeGitHub, fakeGitHub } from "./helpers/fake-github";

type FakeOptions = {
  busyReads?: number;
  members?: number[];
  online?: number[];
  registered?: number[];
  repositories?: number;
};

type Fixture = ReturnType<typeof fixture>;

const CLI_PATH = resolve(import.meta.dir, "../src/cli.ts");
const GH_TOKEN = "gh-login-token";
const EXECUTABLE_MODE = 0o755;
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

function fakeApi({
  busyReads = 0,
  members,
  online = [11, 12, 15, 21],
  registered = [11, 12, 13, 14, 15, 21],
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
      if (method === "GET") return Response.json(runner(id));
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
if [ -n "$HYDRA_TEST_JOB" ]; then "$root/bin/Runner.Worker" spawnclient & fi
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
  const proc = Bun.spawn([process.execPath, CLI_PATH, ...args], {
    cwd: f.root,
    env: {
      ...process.env,
      HOME: join(f.root, "user"),
      HYDRA_GITHUB_API_URL: f.api.url,
      HYDRA_HOME: join(f.root, ".hydra"),
      PATH: `${f.bin}:${process.env.PATH}`,
      ...env,
    },
    stderr: "pipe",
    stdout: "pipe",
  });
  const [exitCode, stdout, stderr] = await Promise.all([
    proc.exited,
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  return { exitCode, output: stdout + stderr };
}

async function start(f: Fixture, id: keyof Fixture["directories"], job = false) {
  const directory = f.directories[id];
  started.push(directory);
  const result = await run(f, ["start", "default", id], job ? { HYDRA_TEST_JOB: "1" } : {});
  expect(result.exitCode).toBe(SUCCESS);
  const deadline = Date.now() + START_TIMEOUT_MS;
  while (!existsSync(join(directory, "_diag/listening"))) {
    if (Date.now() >= deadline) throw new Error(`Runner fixture ${id} did not start`);
    await Bun.sleep(POLL_MS);
  }
  return Number(readFileSync(join(directory, ".pid"), "utf8"));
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
});
