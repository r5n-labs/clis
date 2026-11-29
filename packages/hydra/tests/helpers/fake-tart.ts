import {
  appendFileSync,
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export type FakeVm = {
  accepted?: string;
  exit?: number;
  logs: string;
  processes: string[];
  ready: boolean;
  running: boolean;
};

export type FakeTartState = {
  cloneOs: "darwin" | "linux";
  fail: Record<string, string>;
  guestVersion: string;
  logs: string;
  processesAfterAccept: string[];
  provisioned?: string;
  readyAfterBoot: boolean;
  runFailure?: string;
  version: string;
  vms: Record<string, FakeVm>;
};

export type FakeTartCall = { args: string[]; stdin: string };

export type FakeTartTool = {
  binary: string;
  calls(): FakeTartCall[];
  read(): FakeTartState;
  root: string;
  store: string;
  update(change: (state: FakeTartState) => void): void;
  vm(name: string, os: "darwin" | "linux", running?: boolean): void;
};

const EXECUTABLE = 0o755;
const STATE_FILE = "state.json";
const CALLS_FILE = "calls.log";
const FAILURE = 1;
const LOCK_DIR = "lock";
const LOCK_WAIT_MS = 2;
const RUN_POLL_MS = 50;

export function fakeTartTool(initial: Partial<FakeTartState> = {}): FakeTartTool {
  const root = mkdtempSync(join(tmpdir(), "hydra-tart-"));
  const binary = join(root, "tart");
  const store = join(root, "store");
  mkdirSync(join(store, "vms"), { mode: 0o700, recursive: true });
  save(root, {
    cloneOs: "darwin",
    fail: {},
    guestVersion: "26.4",
    logs: "",
    processesAfterAccept: ["launchd", "Runner.Listener"],
    readyAfterBoot: true,
    version: "2.42.0",
    vms: {},
    ...initial,
  });
  writeFileSync(binary, `#!/bin/sh\nexec '${process.execPath}' '${import.meta.path}' '${root}' "$@"\n`);
  chmodSync(binary, EXECUTABLE);
  const update = (change: (state: FakeTartState) => void) =>
    locked(root, () => {
      const current = load(root);
      change(current);
      save(root, current);
    });
  return {
    binary,
    calls: () => {
      const path = join(root, CALLS_FILE);
      if (!existsSync(path)) return [];
      return readFileSync(path, "utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line) as FakeTartCall);
    },
    read: () => load(root),
    root,
    store,
    update,
    vm: (name, os, running = false) => {
      writeVm(store, name, os);
      update((state) => {
        state.vms[name] = { logs: "", processes: [], ready: running, running };
      });
    },
  };
}

function writeVm(store: string, name: string, os: string): void {
  const directory = join(store, "vms", name);
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, "config.json"), JSON.stringify({ arch: "arm64", os, version: 1 }));
  writeFileSync(join(directory, "disk.img"), `disk of ${name}`);
}

function load(root: string): FakeTartState {
  return JSON.parse(readFileSync(join(root, STATE_FILE), "utf8")) as FakeTartState;
}

function save(root: string, state: FakeTartState): void {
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

async function main(root: string, args: string[]): Promise<number> {
  const interactive = args[0] === "exec" && args[1] === "-i";
  const stdin = interactive ? await Bun.stdin.text() : "";
  appendFileSync(join(root, CALLS_FILE), `${JSON.stringify({ args, stdin })}\n`);
  const verb = args[0] ?? "";
  if (verb === "run") return run(root, args);
  return locked(root, () => respond(root, args, verb, stdin));
}

async function run(root: string, args: string[]): Promise<number> {
  const name = args.at(-1) as string;
  const failure = locked(root, () => {
    const state = load(root);
    const vm = state.vms[name];
    if (state.runFailure !== undefined || !vm) return state.runFailure ?? `no VM ${name}`;
    Object.assign(vm, { ready: state.readyAfterBoot, running: true });
    save(root, state);
    return undefined;
  });
  if (failure !== undefined) {
    process.stderr.write(`${failure}\n`);
    return FAILURE;
  }
  while (existsSync(join(root, STATE_FILE)) && load(root).vms[name]?.running) await Bun.sleep(RUN_POLL_MS);
  return 0;
}

function respond(root: string, args: string[], verb: string, stdin: string): number {
  const state = load(root);
  const failure = state.fail[verb];
  if (failure !== undefined) {
    process.stderr.write(`${failure}\n`);
    return FAILURE;
  }
  const store = join(root, "store", "vms");
  const out = (text: string) => process.stdout.write(text);
  const done = () => {
    save(root, state);
    return 0;
  };
  switch (verb) {
    case "--version":
      out(`${state.version}\n`);
      return 0;
    case "clone": {
      const [, source, name] = args as [string, string, string];
      if (existsSync(join(store, source))) cpSync(join(store, source), join(store, name), { recursive: true });
      else writeVm(join(root, "store"), name, state.cloneOs);
      state.vms[name] = { logs: state.logs, processes: [], ready: false, running: false };
      return done();
    }
    case "set":
      return 0;
    case "exec": {
      const rest = args.slice(args[1] === "-i" ? 2 : 1);
      const vm = state.vms[rest[0] as string];
      if (!vm?.running) return FAILURE;
      const command = rest.slice(1);
      if (command[0] === "true") return 0;
      if (command[0] === "sw_vers") {
        out(`${state.guestVersion}\n`);
        return 0;
      }
      if (command[0] === "sudo") {
        state.provisioned = stdin;
        out("hydra-golden-provisioned\n");
        return done();
      }
      if (command[0] === "/opt/hydra-guest/ready") return vm.ready ? 0 : FAILURE;
      if (command[0] === "/opt/hydra-guest/accept") {
        if (!vm.ready) return FAILURE;
        Object.assign(vm, { accepted: stdin, processes: state.processesAfterAccept, ready: false });
        return done();
      }
      const script = command[2] ?? "";
      if (script.includes("_diag")) {
        out(vm.logs);
        return 0;
      }
      out(vm.processes.map((name) => `/usr/bin/${name}\n`).join(""));
      if (vm.exit !== undefined) out(`exit=${vm.exit}\n`);
      return 0;
    }
    case "stop": {
      const vm = state.vms[args.at(-1) as string];
      if (vm) Object.assign(vm, { processes: [], ready: false, running: false });
      return done();
    }
    case "delete":
      rmSync(join(store, args.at(-1) as string), { force: true, recursive: true });
      delete state.vms[args.at(-1) as string];
      return done();
    default:
      process.stderr.write(`fake tart: unsupported ${args.join(" ")}\n`);
      return FAILURE;
  }
}

if (import.meta.main) {
  const [root, ...args] = process.argv.slice(2);
  process.exitCode = await main(root as string, args);
}
