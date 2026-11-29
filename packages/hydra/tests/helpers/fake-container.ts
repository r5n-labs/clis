import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmdirSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export type FakeContainer = {
  accepted?: string;
  id: string;
  labels: Record<string, string>;
  logs: string;
  mounts: { destination: string; type: Record<string, unknown> }[];
  networks: string[];
  processes: string[];
  ready: boolean;
  started: boolean;
  state: "running" | "stopped";
};

export type FakeNetwork = { labels: Record<string, string>; name: string; subnet: string };

export type FakeContainerState = {
  containers: FakeContainer[];
  extraMounts: FakeContainer["mounts"];
  fail: Record<string, string>;
  hang: string[];
  logs: string;
  networks: FakeNetwork[];
  omitFields: string[];
  processesAfterAccept: string[];
  readyAfterStart: boolean;
  services: string | undefined;
  version: string;
};

export type FakeCall = { args: string[]; stdin: string };

export type FakeContainerTool = {
  binary: string;
  calls(): FakeCall[];
  read(): FakeContainerState;
  root: string;
  update(change: (state: FakeContainerState) => void): void;
};

const EXECUTABLE = 0o755;
const STATE_FILE = "state.json";
const CALLS_FILE = "calls.log";
const HANG_MS = 120_000;
const FAILURE = 1;
const STARTED_AT = 815_000_000;
const LOCK_DIR = "lock";
const LOCK_WAIT_MS = 2;

export function fakeContainerTool(initial: Partial<FakeContainerState> = {}): FakeContainerTool {
  const root = mkdtempSync(join(tmpdir(), "hydra-container-"));
  const binary = join(root, "container");
  const state: FakeContainerState = {
    containers: [],
    extraMounts: [],
    fail: {},
    hang: [],
    logs: "",
    networks: [],
    omitFields: [],
    processesAfterAccept: ["sh", "Runner.Listener"],
    readyAfterStart: true,
    services: "container-apiserver version 1.7.1 (build: release, commit: 0000000)",
    version: "1.7.1",
    ...initial,
  };
  save(root, state);
  writeFileSync(binary, `#!/bin/sh\nexec '${process.execPath}' '${import.meta.path}' '${root}' "$@"\n`);
  chmodSync(binary, EXECUTABLE);
  return {
    binary,
    calls: () => {
      const path = join(root, CALLS_FILE);
      if (!existsSync(path)) return [];
      return readFileSync(path, "utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line) as FakeCall);
    },
    read: () => load(root),
    root,
    update: (change) =>
      locked(root, () => {
        const current = load(root);
        change(current);
        save(root, current);
      }),
  };
}

function load(root: string): FakeContainerState {
  return JSON.parse(readFileSync(join(root, STATE_FILE), "utf8")) as FakeContainerState;
}

function save(root: string, state: FakeContainerState): void {
  const path = join(root, STATE_FILE);
  writeFileSync(`${path}.tmp`, JSON.stringify(state));
  renameSync(`${path}.tmp`, path);
}

function locked<T>(root: string, work: () => T): T {
  const lock = join(root, LOCK_DIR);
  for (;;) {
    try {
      mkdirSync(lock);
      break;
    } catch {
      Bun.sleepSync(LOCK_WAIT_MS);
    }
  }
  try {
    return work();
  } finally {
    rmdirSync(lock);
  }
}

function option(args: readonly string[], name: string): string[] {
  return args.flatMap((arg, index) =>
    arg === name && args[index + 1] !== undefined ? [args[index + 1] as string] : [],
  );
}

function managed(container: FakeContainer, omitFields: readonly string[]) {
  const configuration: Record<string, unknown> = {
    capAdd: [],
    capDrop: ["ALL"],
    id: container.id,
    labels: container.labels,
    mounts: container.mounts.map((mount) => ({ ...mount, options: [], source: "" })),
    networks: container.networks.map((network) => ({ network, options: { hostname: container.id } })),
    publishedPorts: [],
    publishedSockets: [],
    ssh: false,
    virtualization: false,
  };
  for (const field of omitFields) delete configuration[field];
  return {
    configuration,
    id: container.id,
    status: {
      networks:
        container.state === "running"
          ? container.networks.map((network) => ({ hostname: container.id, ipv4Address: "x", network }))
          : [],
      startedDate: container.started ? STARTED_AT : null,
      state: container.state,
    },
  };
}

async function main(root: string, args: string[]): Promise<number> {
  const interactive = args.includes("--interactive");
  const stdin = interactive ? await Bun.stdin.text() : "";
  appendFileSync(join(root, CALLS_FILE), `${JSON.stringify({ args, stdin })}\n`);
  const verb = args[0] === "network" || args[0] === "system" ? `${args[0]} ${args[1]}` : (args[0] ?? "");
  if (load(root).hang.includes(verb)) await Bun.sleep(HANG_MS);
  return locked(root, () => respond(root, args, verb, stdin));
}

function respond(root: string, args: string[], verb: string, stdin: string): number {
  const state = load(root);
  const failure = state.fail[verb];
  if (failure !== undefined) {
    process.stderr.write(`${failure.replace("{stdin}", stdin)}\n`);
    return FAILURE;
  }
  const out = (value: unknown) => process.stdout.write(typeof value === "string" ? value : JSON.stringify(value));
  const named = (id: string | undefined) => state.containers.find((container) => container.id === id);
  const done = () => {
    save(root, state);
    return 0;
  };

  switch (verb) {
    case "system version":
      out([
        { appName: "container", buildType: "release", commit: "0000000", version: state.version },
        ...(state.services === undefined
          ? []
          : [{ appName: "container-apiserver", buildType: "release", commit: "0000000", version: state.services }]),
      ]);
      return 0;
    case "network list":
      out(
        state.networks.map((network) => ({
          configuration: { ipv4Subnet: network.subnet, labels: network.labels, mode: "nat", name: network.name },
          id: network.name,
          status: { ipv4Gateway: "x", ipv4Subnet: network.subnet },
        })),
      );
      return 0;
    case "network create": {
      const name = args.at(-1) as string;
      const subnet = option(args, "--subnet")[0] as string;
      const labels = Object.fromEntries(option(args, "--label").map((label) => label.split("=", 2)));
      state.networks.push({ labels, name, subnet });
      return done();
    }
    case "list":
      out(state.containers.map((container) => managed(container, state.omitFields)));
      return 0;
    case "create": {
      const id = option(args, "--name")[0] as string;
      if (named(id)) {
        process.stderr.write(`container ${id} already exists\n`);
        return FAILURE;
      }
      state.containers.push({
        id,
        labels: Object.fromEntries(option(args, "--label").map((label) => label.split("=", 2))),
        logs: state.logs,
        mounts: [
          ...option(args, "--tmpfs").map((destination) => ({ destination, type: { tmpfs: {} } })),
          ...state.extraMounts,
        ],
        networks: option(args, "--network"),
        processes: [],
        ready: false,
        started: false,
        state: "stopped",
      });
      return done();
    }
    case "start": {
      const container = named(args[1]);
      if (!container) return FAILURE;
      Object.assign(container, { ready: state.readyAfterStart, started: true, state: "running" });
      return done();
    }
    case "exec": {
      const rest = args.slice(1).filter((arg) => arg !== "--interactive");
      const container = named(rest[0]);
      if (container?.state !== "running") return FAILURE;
      if (rest[1] === "/opt/hydra-guest/ready") return container.ready ? 0 : FAILURE;
      if (rest[1] === "/bin/sh") {
        out(container.processes.map((name) => `${name}\n`).join(""));
        return 0;
      }
      if (rest[1] !== "/opt/hydra-guest/accept" || !container.ready) return FAILURE;
      Object.assign(container, { accepted: stdin, processes: state.processesAfterAccept, ready: false });
      return done();
    }
    case "stop": {
      const container = named(args.at(-1));
      if (container) Object.assign(container, { processes: [], ready: false, state: "stopped" });
      return done();
    }
    case "delete":
      state.containers = state.containers.filter((container) => container.id !== args.at(-1));
      return done();
    case "logs":
      out(named(args[1])?.logs ?? "");
      return 0;
    default:
      process.stderr.write(`fake container: unsupported ${args.join(" ")}\n`);
      return FAILURE;
  }
}

if (import.meta.main) {
  const [root, ...args] = process.argv.slice(2);
  process.exitCode = await main(root as string, args);
}
