import { afterEach, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDirectoryFactory } from "@r5n/cli-core/testing";
import { createGitHubClient } from "../src/github";
import { createScaleSetClient } from "../src/github/scaleset";
import { writeGuardRecord } from "../src/guard";
import { MAX_OFFER_POOLS } from "../src/host/offers";
import { imageRecordPath } from "../src/images";
import { readScaleSetRecords, writeScaleSetRecords } from "../src/pools/scale-sets";
import { openLedger } from "../src/supervisor";
import { hydraEnv, runHydra } from "./helpers/cli";
import { UNREACHABLE_API_URL } from "./helpers/fake-github";
import {
  type FakeScaleSetOptions,
  type FakeScaleSetService,
  fakeScaleSetService,
  INSTALLATION_TOKEN,
} from "./helpers/fake-scaleset";

const EXECUTABLE_MODE = 0o755;
const PRIVATE_MODE = 0o600;
const MODE_BITS = 0o777;
const SHARED_DIR_MODE = 0o777;
const SUCCESS = 0;
const FAILURE = 1;
const NAME_INDEX = 2;
const LABELS = "self-hosted,Linux,ARM64,acme-linux";
const ADD = [
  "pool",
  "add",
  "linux",
  "--fleet",
  "acme",
  "--url",
  "https://github.com/acme",
  "--runner-group",
  "default",
  "--labels",
  LABELS,
  "--guest-os",
  "linux",
  "--driver",
  "apple-container",
  "--demand",
  "scaleset",
  "--ceiling",
  "none",
  "--cpus",
  "2",
  "--memory-mib",
  "3072",
  "--disk-gib",
  "30",
  "--host",
  "build1",
];

const fakes: FakeScaleSetService[] = [];

afterEach(async () => {
  await Promise.all(fakes.splice(0).map((fake) => fake.stop()));
});
const tempRoot = tempDirectoryFactory("hydra-pool-");

function fixture(options: FakeScaleSetOptions = {}) {
  const root = tempRoot();
  const bin = join(root, "bin");
  const home = join(root, "home");
  mkdirSync(bin);
  mkdirSync(home);
  writeFileSync(join(bin, "gh"), `#!/bin/sh\necho ${INSTALLATION_TOKEN}\n`, { mode: EXECUTABLE_MODE });
  const fake = fakeScaleSetService(options);
  fakes.push(fake);
  return { bin, fake, home, root };
}

async function hydra(f: ReturnType<typeof fixture>, argv: readonly string[], apiUrl = f.fake.url) {
  return runHydra(argv, {
    cwd: f.root,
    env: hydraEnv(f.root, { HYDRA_GITHUB_API_URL: apiUrl, PATH: `${f.bin}:/usr/bin:/bin` }),
  });
}

function config(f: ReturnType<typeof fixture>) {
  return JSON.parse(readFileSync(join(f.home, "config.json"), "utf8"));
}

function records(f: ReturnType<typeof fixture>) {
  return JSON.parse(readFileSync(join(f.home, "ledger/scalesets.json"), "utf8")).scaleSets;
}

test("pool add creates the scale set and records it, pool set keeps it, and pool remove deletes it", async () => {
  const f = fixture();

  const added = await hydra(f, ADD);
  expect(added.output).toContain("Created scale set acme-linux-build1");
  expect(added.exitCode).toBe(SUCCESS);
  const [scaleSet] = [...f.fake.scaleSets.values()];
  expect(scaleSet).toMatchObject({ disableUpdate: true, name: "acme-linux-build1", runnerGroupId: 1 });
  expect(scaleSet?.labels.map((label) => label.name)).toEqual(LABELS.split(","));
  expect(records(f)).toEqual({
    linux: { id: scaleSet?.id, labels: LABELS.split(","), name: "acme-linux-build1", runnerGroupId: 1 },
  });
  expect(statSync(join(f.home, "ledger/scalesets.json")).mode & MODE_BITS).toBe(PRIVATE_MODE);
  expect(config(f).fleet).toEqual({ id: "acme" });
  expect(config(f).pools.linux).toMatchObject({ ceiling: "none", demand: "scaleset", driver: "apple-container" });
  expect(f.fake.sessions.size).toBe(0);

  const switched = await hydra(f, ["pool", "set", "linux", "--demand", "poll", "--ceiling", "4"]);
  expect(switched.exitCode).toBe(SUCCESS);
  expect(switched.output).toContain("Its scale set stays registered");
  expect(config(f).pools.linux).toMatchObject({ ceiling: 4, demand: "poll" });
  expect(f.fake.scaleSets.size).toBe(1);

  const back = await hydra(f, ["pool", "set", "linux", "--demand", "scaleset"]);
  expect(back.output).toContain("keeps scale set acme-linux-build1");
  expect(f.fake.scaleSets.size).toBe(1);

  const removed = await hydra(f, ["pool", "remove", "linux"]);
  expect(removed.output).toContain("Deleted scale set acme-linux-build1");
  expect(removed.exitCode).toBe(SUCCESS);
  expect(f.fake.scaleSets.size).toBe(0);
  expect(records(f)).toEqual({});
  expect(config(f).pools).toEqual({});
});

test("pool add refuses a scale set of that name with other labels and records nothing", async () => {
  const f = fixture();
  const client = createScaleSetClient({
    apiUrl: f.fake.url,
    github: createGitHubClient({ apiUrl: f.fake.url, auth: { token: async () => INSTALLATION_TOKEN } }),
    url: "https://github.com/acme",
  });
  await client.createScaleSet({ labels: ["self-hosted", "old-label"], name: "acme-linux-build1", runnerGroupId: 1 });

  const result = await hydra(f, ADD);

  expect(result.exitCode).toBe(FAILURE);
  expect(result.output).toContain("already exists with other labels");
  expect(result.output).toContain("Delete that scale set first");
  expect(result.output).not.toContain("Check the GitHub credentials");
  expect(f.fake.scaleSets.size).toBe(1);
  expect(existsSync(join(f.home, "config.json"))).toBe(false);
  expect(existsSync(join(f.home, "ledger/scalesets.json"))).toBe(false);
});

test("GitHub failures stop pool add and pool remove with the access scale sets need", async () => {
  const refuseDeletes = (request: Request) =>
    request.method === "DELETE" ? Response.json({ message: "forbidden" }, { status: 403 }) : undefined;
  const f = fixture({ route: refuseDeletes });
  const SCALE_SET_HINT = "scale sets need the Self-hosted runners organisation permission";

  const add = await hydra(f, ADD, UNREACHABLE_API_URL);
  expect((await hydra(f, ADD)).exitCode).toBe(SUCCESS);
  const lookup = await hydra(f, ["pool", "remove", "linux"], UNREACHABLE_API_URL);
  const deletion = await hydra(f, ["pool", "remove", "linux"]);

  for (const result of [add, lookup, deletion]) {
    expect(result.exitCode).toBe(FAILURE);
    expect(result.output).toContain(SCALE_SET_HINT);
  }
  expect(f.fake.scaleSets.size).toBe(1);
  expect(Object.keys(records(f))).toEqual(["linux"]);
});

test("a poll pool needs no scale set, and an invalid setting names the pool's setting", async () => {
  const f = fixture();
  const poll = ADD.map((value) => (value === "scaleset" ? "poll" : value));

  const added = await hydra(f, poll, UNREACHABLE_API_URL);
  expect(added.exitCode).toBe(SUCCESS);
  expect(config(f).pools.linux.demand).toBe("poll");

  const invalid = await hydra(f, ["pool", "set", "linux", "--ceiling", "lots"]);
  expect(invalid.exitCode).toBe(FAILURE);
  expect(invalid.output).toContain("pools.linux.ceiling must be");
  expect(invalid.output).toContain("Run 'hydra pool set --help' for the settings it changes");

  const invalidAdd = await hydra(
    f,
    poll.map((value, index) => (index === NAME_INDEX ? "other" : value === "none" ? "lots" : value)),
    UNREACHABLE_API_URL,
  );
  expect(invalidAdd.exitCode).toBe(FAILURE);
  expect(invalidAdd.output).toContain("pools.other.ceiling must be");
  expect(invalidAdd.output).toContain("Run 'hydra pool add --help' for the settings a pool takes");
});

test("pool remove refuses while a slot of the pool still has a guest to destroy", async () => {
  const f = fixture();
  expect((await hydra(f, ADD)).exitCode).toBe(SUCCESS);
  const ledger = openLedger(f.home);
  ledger.request({ driver: "apple-container", name: "linux-0a0b0c", pool: "linux" });
  ledger.record("linux-0a0b0c", { kind: "lease-granted", lease: "lease-0a0b0c" });
  ledger.record("linux-0a0b0c", { kind: "prepare" });
  ledger.record("linux-0a0b0c", { kind: "drain" });

  const result = await hydra(f, ["pool", "remove", "linux"]);

  expect(result.exitCode).toBe(FAILURE);
  expect(result.output).toContain("1 slot(s) in the ledger that have not ended");
  expect(f.fake.scaleSets.size).toBe(1);
  expect(Object.keys(records(f))).toEqual(["linux"]);
  expect(Object.keys(config(f).pools)).toEqual(["linux"]);
});

test("pool remove refuses to delete a scale set whose id now names another scale set", async () => {
  const f = fixture();
  expect((await hydra(f, ADD)).exitCode).toBe(SUCCESS);
  const [scaleSet] = [...f.fake.scaleSets.values()];
  if (!scaleSet) throw new Error("pool add created no scale set");
  scaleSet.name = "acme-other-build1";

  const result = await hydra(f, ["pool", "remove", "linux"]);

  expect(result.exitCode).toBe(FAILURE);
  expect(result.output).toContain("not the recorded acme-linux-build1");
  expect(f.fake.scaleSets.has(scaleSet.id)).toBe(true);
  expect(Object.keys(records(f))).toEqual(["linux"]);
  expect(Object.keys(config(f).pools)).toEqual(["linux"]);
});

test("scale set records are refused when other users can write their directory", () => {
  const { home } = fixture();
  const record = { id: 7, labels: ["acme-linux"], name: "acme-linux-build1", runnerGroupId: 1 };
  writeScaleSetRecords(home, { linux: record });
  expect(readScaleSetRecords(home)).toEqual({ linux: record });

  chmodSync(join(home, "ledger"), SHARED_DIR_MODE);

  expect(() => readScaleSetRecords(home)).toThrow("can be written by other users");
  expect(() => writeScaleSetRecords(home, {})).toThrow("can be written by other users");
  expect(readFileSync(join(home, "ledger/scalesets.json"), "utf8")).toContain("acme-linux-build1");
});

test("serve refuses to run pools that no alert sink would report on", async () => {
  const f = fixture();
  expect((await hydra(f, ADD)).exitCode).toBe(SUCCESS);

  const result = await hydra(f, ["serve"]);

  expect(result.exitCode).toBe(FAILURE);
  expect(result.output).toContain("Pools need an alert sink");
});

test("serve refuses a home without pools", async () => {
  const f = fixture();

  const result = await hydra(f, ["serve"]);

  expect(result.exitCode).toBe(FAILURE);
  expect(result.output).toContain("This home has no pools to serve");
});

test("serve tells a fleet with more scale-set pools than the host daemon serves to split them", async () => {
  const f = fixture();
  const names = Array.from({ length: MAX_OFFER_POOLS + 1 }, (_, index) => `pool${index}`);
  const pools = Object.fromEntries(
    names.map((name) => [
      name,
      {
        ceiling: "none",
        demand: "scaleset",
        driver: "apple-container",
        guestOs: "linux",
        labels: ["self-hosted", "Linux", "ARM64", name],
        resources: { cpus: 1, diskGiB: 10, memoryMiB: 1024 },
        runnerGroup: "default",
        url: "https://github.com/acme",
      },
    ]),
  );
  const fleet = { id: "acme", networks: { range: "10.200.0.0/16", subnetPrefix: 24 } };
  writeFileSync(
    join(f.home, "config.json"),
    JSON.stringify({ alerts: { command: { argv: ["/bin/echo"] } }, fleet, pools, profiles: {} }),
  );
  writeScaleSetRecords(
    f.home,
    Object.fromEntries(
      names.map((name, index) => [name, { id: index + 1, labels: ["self-hosted"], name, runnerGroupId: 1 }]),
    ),
  );
  writeGuardRecord(f.home, { pools: {}, recordedAt: new Date().toISOString() });
  const digest = `sha256:${"a".repeat(64)}`;
  mkdirSync(join(f.home, "images"));
  writeFileSync(
    imageRecordPath(f.home, digest),
    JSON.stringify({
      arch: "arm64",
      builder: "container",
      builtAt: new Date().toISOString(),
      digest,
      kind: "linux",
      reference: `localhost/hydra/runner-linux@${digest}`,
      runner: "2.338.2",
      tag: "localhost/hydra/runner-linux:2.338.2-arm64",
      variant: "plain",
    }),
    { mode: PRIVATE_MODE },
  );
  writeFileSync(join(f.bin, "uname"), '#!/bin/sh\ncase "$1" in -s) echo Darwin ;; -m) echo arm64 ;; esac\n', {
    mode: EXECUTABLE_MODE,
  });
  writeFileSync(join(f.bin, "sw_vers"), "#!/bin/sh\necho 27.2.1\n", { mode: EXECUTABLE_MODE });

  const result = await hydra(f, ["serve"]);

  expect(result.exitCode).toBe(FAILURE);
  expect(result.output).toContain(`at most ${MAX_OFFER_POOLS} pools of one fleet`);
  expect(result.output).toContain("Split the pools between fleets");
});
