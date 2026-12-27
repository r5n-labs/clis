import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { hostname } from "node:os";
import { dirname, join } from "node:path";
import { requireInside, requireOwnHome } from "./own-home";
import { answersKeepTheirQuestion } from "./reference-answers";
import { doctorActs } from "./reference-doctor";
import { checkout, input, inputFile, inputLines, inputs, loadSource, plain, type Query } from "./reference-kit";
import { watchActs } from "./reference-watch";

type Act = [place: string, name: string, ...args: unknown[]];
type Run = (root: string, ...args: never[]) => unknown;
type Fields = Record<string, unknown>;
type LimitedCase = [seconds: number, vars: Record<string, string>, ...argv: string[]];
type Worker = { child: Bun.Subprocess; files: { log: string; result: string }; pid: number };

const PERMISSIONS = 0o777;
const PROGRAM_MODE = 0o755;
const FILE_MODE = 0o644;
const OCTAL = 8;
const COMMIT_MARK = "@";
const HUGE_ARGUMENT = 3_000_000;
const LONGEST_SHOWN = 1000;
const DEAD_PID = 99_999_999;
const LONG_REPETITION = /([ab])\1{999,}/g;
const DATE = "2026-01-05T10:00:00Z";
const DATES = { GIT_AUTHOR_DATE: DATE, GIT_COMMITTER_DATE: DATE };

const queue = (name: string) => loadSource(`services/run-queue/${name}.ts`);
const home = () => process.cwd();

function failure(error: unknown): string {
  if (!(error instanceof Error)) throw error;
  const { _tag = "", hint = "" } = error as Error & { _tag?: string; hint?: string };
  const cause = error.cause instanceof Error ? error.cause.message : "";
  return `${_tag} ${error.message} | ${hint} | ${cause}`;
}

async function shown(run: () => unknown): Promise<string> {
  const { stableLine } = await loadSource("domain/json.ts");
  try {
    return `ok ${stableLine((await run()) ?? null).trimEnd()}`;
  } catch (error) {
    return failure(error);
  }
}

function contentsUnder(directory: string, from = ""): string[] {
  if (!existsSync(join(directory, from))) return [];
  return readdirSync(join(directory, from))
    .sort()
    .flatMap((name) => {
      const path = join(from, name);
      const found = statSync(join(directory, path));
      const mode = (found.mode & PERMISSIONS).toString(OCTAL);
      if (found.isDirectory()) return [`${path}/ ${mode}`, ...contentsUnder(directory, path)];
      return [`${path} ${mode} ${readFileSync(join(directory, path), "utf8")}`];
    });
}

function shell(root: string, script: string): string {
  const ran = Bun.spawnSync(["sh", "-euc", script], { cwd: root, env: { ...process.env, ...DATES } });
  if (ran.exitCode !== 0) throw new Error(`The act failed: ${script}\n${ran.stderr.toString()}`);
  return ran.stdout.toString();
}

function put(root: string, path: string, value: unknown, program = false): void {
  const file = join(root, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, typeof value === "string" ? value : JSON.stringify(value));
  chmodSync(file, program ? PROGRAM_MODE : FILE_MODE);
}

async function fileActs(): Promise<Record<string, Run>> {
  const { pruneRunFiles } = await loadSource("services/run-ledger/retention.ts");
  const { runPaths } = await queue("paths");
  return {
    files: (root: string, path: string) => contentsUnder(join(root, path)),
    paths: (root: string) => runPaths(root),
    program: (root: string, path: string, text: string) => put(root, path, text, true),
    pruneRunFiles: async (root: string, run: string) => pruneRunFiles(await runPaths(root), run),
    put,
    sh: shell,
  };
}

async function leaseActs(): Promise<Record<string, Run>> {
  const leases = await queue("lease");
  const locks = await queue("lock");
  const { claimLease } = await queue("hooks");
  const { runPaths } = await queue("paths");
  return {
    claimLease: async (root: string, id: string, me: Fields, run: string | null) =>
      claimLease(await runPaths(root), id, me, run, () => "now"),
    leaseIds: async (root: string) => leases.leaseIds(await runPaths(root)),
    listLeases: async (root: string) => leases.listLeases(await runPaths(root)),
    ownedHere: (_root: string, lock: Fields, here: Fields) => locks.ownedHere(lock, here),
    readableLeases: async (root: string) => leases.readableLeases(await runPaths(root)),
    readLease: async (root: string, id: string) => leases.readLease(await runPaths(root), id),
    readRunLock: async (root: string) => locks.readRunLock(await runPaths(root)),
    refuseLiveLock: async (root: string) => locks.refuseLiveLock(await runPaths(root)),
    releaseRunLock: async (root: string, run: string) => locks.releaseRunLock(await runPaths(root), run),
    removeLease: async (root: string, id: string) => leases.removeLease(await runPaths(root), id),
    takeFreeRunLock: async (root: string, fields: Fields) => locks.takeFreeRunLock(await runPaths(root), fields),
    takeRunLock: async (root: string, fields: Fields) => locks.takeRunLock(await runPaths(root), fields),
    updateLease: async (root: string, id: string, state: string, skippedRuns: number) =>
      leases.updateLease(await runPaths(root), id, (lease: Fields) => ({ ...lease, skippedRuns, state })),
    writeLease: async (root: string, lease: Fields) => leases.writeLease(await runPaths(root), lease),
  };
}

async function gitActs(): Promise<Record<string, Run>> {
  const git = await queue("git");
  const location = await queue("location");
  const { runPaths } = await queue("paths");
  const placed = async (root: string, setting: string) => {
    const paths = await runPaths(root);
    return [paths, location.resolveLocation(paths, setting)];
  };
  return {
    ancestor: git.ancestor,
    createLocation: (_root: string, path: string) => location.createLocation(path),
    deleteRef: git.deleteRef,
    ensureExcluded: async (root: string, setting: string) => location.ensureExcluded(...(await placed(root, setting))),
    insideLocation: async (root: string, setting: string, path: string) =>
      location.insideLocation((await placed(root, setting))[1], path),
    linkedPathOf: (_root: string, path: string) => location.linkedPathOf(path),
    moveRef: git.moveRef,
    realPathOf: (_root: string, path: string) => location.realPathOf(path),
    requireUsableLocation: async (root: string, setting: string) =>
      location.requireUsableLocation(...(await placed(root, setting))),
    resolveLocation: async (root: string, setting: string) => (await placed(root, setting))[1],
    revision: git.revision,
    runLimited: git.runLimited,
    taskGit: async (root: string, args: string[], allowed: number[], text?: string) => {
      const { exitCode, stderr, stdout } = await git.taskGit(root, args, allowed, text);
      return { exitCode, stderr, stdout };
    },
    taskHead: git.taskHead,
    taskStateDirectory: git.taskStateDirectory,
  };
}

async function branchActs(): Promise<Record<string, Run>> {
  const branch = await queue("branch");
  const tip = await queue("tip");
  const claims = await loadSource("services/worktrees.ts");
  const { runPaths } = await queue("paths");
  return {
    applyStartRule: async (root: string, name: string, head: string, run: string) =>
      branch.applyStartRule(await runPaths(root), root, name, head, run),
    checkedOutIn: branch.checkedOutIn,
    claimsElsewhere: async (root: string) => [...(await claims.claimsElsewhere(root))],
    doneOnBranch: async (root: string, name: string) => [...(await claims.doneOnBranch(root, name))],
    holderOf: claims.holderOf,
    moveBranch: async (root: string, name: string, from: string, to: string) =>
      branch.moveBranch(await runPaths(root), root, name, from, to),
    readBranchFile: async (root: string) => branch.readBranchFile(await runPaths(root)),
    readTip: tip.readTip,
    requireUsableBranch: async (root: string, name: string) =>
      branch.requireUsableBranch(await runPaths(root), root, name),
    statusesAt: async (root: string, commit: string) =>
      [...(await tip.statusesAt(root, commit))].map(([id, status]) => [id, typeof status === "string" ? status : null]),
    writeBranchFile: async (root: string, name: string, at: string | null, next: string | null) =>
      branch.writeBranchFile(await runPaths(root), name, at, next),
  };
}

async function workerActs(): Promise<Record<string, Run>> {
  const workers = await loadSource("services/run-worker-process.ts");
  const { runPaths } = await queue("paths");
  const readResult = (path: string) => {
    const result = workers.readWorkerResult(path);
    if (result.kind !== "error") return result.kind === "report" ? result.report : null;
    const { _tag, hint, message } = result.error;
    return { hint: hint ?? "", message, tag: _tag };
  };
  return {
    readWorkerResult: (root: string, path: string) => readResult(join(root, path)),
    startWorker: async (root: string, program: string, run: string, id: string, options: Fields) => {
      process.execPath = join(home(), program);
      const worker: Worker = workers.startWorker(await runPaths(root), run, id, root, options);
      const exitCode = await worker.child.exited;
      return { ...worker.files, exitCode };
    },
    stopWorkers: async (root: string, program: string, run: string, ids: string[]) => {
      process.execPath = join(home(), program);
      const paths = await runPaths(root);
      const started: Worker[] = ids.map((id) => workers.startWorker(paths, run, id, root, {}));
      for (const id of ids) while (!existsSync(join(root, `${id}.ready`))) Bun.sleepSync(1);
      await workers.stopWorkers(started.map((worker) => worker.child));
    },
  };
}

async function agentActs(): Promise<Record<string, Run>> {
  const { agentEnvironment, runAgentProcess, selectAgent } = await loadSource("services/agent-process.ts");
  const { grantTrust, trustStatus } = await loadSource("services/trust/status.ts");
  const { readConfig } = await loadSource("services/store.ts");
  return {
    runAgent: async (root: string, request: Fields, prompt: string, how: Fields) => {
      const config = readConfig(root);
      const agent = selectAgent(config, request);
      const result = await runAgentProcess(agent, how.huge === undefined ? prompt : "h".repeat(HUGE_ARGUMENT), {
        cwd: root,
        environment: agentEnvironment(agent.config),
        stdout: "capture",
        timeoutSeconds: how.seconds,
        trust: { config, root },
        ...(how.held === undefined ? {} : { onSpawn: () => put(root, "held", "") }),
      });
      const shown = result.stdout.length > LONGEST_SHOWN ? `${result.stdout.length} bytes` : result.stdout;
      return [result.exitCode, result.timedOut, shown, result.overflowed];
    },
    trustConfig: (root: string) => {
      const config = readConfig(root);
      grantTrust(root, config, trustStatus(root, config));
    },
  };
}

async function places() {
  const { processSpace } = await loadSource("services/process-space.ts");
  const { startToken } = await loadSource("services/process-identity.ts");
  return { host: hostname(), space: processSpace(), start: startToken(process.pid) };
}

function given(value: unknown, root: string, here: Awaited<ReturnType<typeof places>>): unknown {
  if (Array.isArray(value)) return value.map((item) => given(item, root, here));
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, given(item, root, here)]));
  }
  if (typeof value !== "string") return value;
  if (value === "<pid>") return process.pid;
  if (value === "<start>") return here.start;
  if (value === "<space>") return here.space;
  if (value === "<host>") return here.host;
  if (value.startsWith(COMMIT_MARK)) return shell(root, `git rev-parse --verify '${value.slice(1)}'`).trim();
  return value.replaceAll("<dir>", home());
}

function masked(text: string, here: Awaited<ReturnType<typeof places>>): string {
  return plain(text)
    .replaceAll(JSON.stringify(here.host), '"<host>"')
    .replaceAll(here.space ?? "\0", "<space>")
    .replaceAll(String(here.start), "<start>")
    .replaceAll(`\\"${here.host}\\"`, '\\"<host>\\"')
    .replaceAll(`"pid":${process.pid},`, '"pid":<pid>,')
    .replaceAll(`pid\\": ${process.pid},`, 'pid\\": <pid>,')
    .replaceAll(`(pid ${process.pid},`, "(pid <pid>,")
    .replaceAll(`(pid ${process.pid})`, "(pid <pid>)")
    .replaceAll(`process ${process.pid} is gone`, "process <pid> is gone");
}

export const queueQueries: Record<string, Query> = {
  "queue-acts": async () => {
    const known: Record<string, Run> = {
      ...(await fileActs()),
      ...(await leaseActs()),
      ...(await gitActs()),
      ...(await branchActs()),
      ...(await workerActs()),
      ...(await agentActs()),
      ...(await doctorActs()),
    };
    const acts = JSON.parse(inputFile(0)) as Act[];
    for (const [name, value] of input(1) as [string, string][]) process.env[name] = value.replaceAll("<dir>", home());
    requireOwnHome(home());
    for (const [place] of acts) requireInside(home(), place);
    const here = await places();
    const lines: string[] = [];
    for (const [place, name, ...args] of acts) {
      const act = known[name];
      if (!act) throw new Error(`No act ${name}`);
      const root = join(home(), place);
      const result = await shown(() => act(root, ...(given(args, root, here) as never[])));
      lines.push(`${place} ${name} ${JSON.stringify(args)}`, masked(result, here));
    }
    return lines.join("\n");
  },
  "queue-files": async () => {
    requireOwnHome(home());
    const { readRunLock } = await queue("lock");
    const { readBranchFile } = await queue("branch");
    const { pathsUnder } = await queue("paths");
    const { stableStringify } = await loadSource("domain/json.ts");
    const { readLease, storeLease } = await queue("lease");
    const { newestReport } = await queue("report");
    const { readWorkerResult } = await workerActs();
    const paths = pathsUnder(home(), home());
    const kinds: Record<string, (text: string) => unknown> = {
      branch: (text) => {
        put(paths.run, "branch.json", text);
        return readBranchFile(paths);
      },
      lease: (text) => {
        put(paths.tasks, "a.json", text);
        storeLease(paths, { ...readLease(paths, "a"), task: "b" });
        return readFileSync(join(paths.tasks, "b.json"), "utf8").replace('"task": "b"', '"task": "a"');
      },
      lock: (text) => {
        put(paths.run, "lock.json", text);
        return readRunLock(paths);
      },
      report: (text) => {
        put(paths.reports, "20260101-000000-000.json", text);
        return newestReport(paths);
      },
      worker: (text) => {
        put(home(), "worker.json", text);
        return readWorkerResult?.(home(), ...(["worker.json"] as never[]));
      },
    };
    const lines = inputLines(([kind, text]: [string, string]) => {
      try {
        return `ok ${JSON.stringify(stableStringify(kinds[kind]?.(text) ?? null))}`;
      } catch (error) {
        return failure(error).replaceAll("\n", " ");
      }
    });
    return plain(lines);
  },
  "limited-alone": async () => {
    const { runLimited } = await queue("git");
    const [seconds, , ...argv] = input(0) as LimitedCase;
    const { exitCode, started, tail, timedOut } = await runLimited(home(), argv, seconds);
    return JSON.stringify([exitCode, started, timedOut, tail]);
  },
  "limited-commands": async () => {
    requireOwnHome(home());
    const reference = [process.execPath, "--no-env-file", "--config=/dev/null", Bun.main, checkout, "limited-alone"];
    const lines = (input(0) as LimitedCase[]).map((given) => {
      const env = { ...process.env, ...given[1] };
      const ran = Bun.spawnSync([...reference, JSON.stringify(given)], { cwd: home(), env, stdin: "ignore" });
      return `${JSON.stringify(given)}\n${ran.stdout.toString().trimEnd()}\n${JSON.stringify(ran.stderr.toString())}`;
    });
    return plain(lines.join("\n")).replace(LONG_REPETITION, (run, letter) => `<${run.length} ${letter}>`);
  },
  "run-race": async () => {
    const [common = "", counter = "", run = "", rounds = ""] = inputs;
    const { pathsUnder } = await queue("paths");
    const { releaseRunLock, takeRunLock } = await queue("lock");
    const { startToken } = await loadSource("services/process-identity.ts");
    const paths = pathsUnder(common, common);
    const claim = { branch: "b", pid: process.pid, root: common, run, start: startToken(process.pid), startedAt: "s" };
    const taken = async (): Promise<boolean> => {
      try {
        await takeRunLock(paths, claim);
        return true;
      } catch (error) {
        if ((error as { _tag?: string })._tag !== "RunInProgress") throw error;
        return false;
      }
    };
    for (let round = 0; round < Number(rounds); round += 1) {
      while (!(await taken())) await Bun.sleep(1);
      const count = Number(readFileSync(counter, "utf8"));
      await Bun.sleep(2);
      writeFileSync(counter, String(count + 1));
      if (round % 2 === 0) releaseRunLock(paths, run);
      else {
        const left = { ...JSON.parse(readFileSync(paths.lock, "utf8")), pid: DEAD_PID };
        writeFileSync(`${paths.lock}.${run}`, JSON.stringify(left));
        renameSync(`${paths.lock}.${run}`, paths.lock);
      }
    }
    return "";
  },
  "queue-story": () => {
    requireOwnHome(home());
    const runner = `#!/bin/sh\nexec '${process.execPath}' --no-env-file --config=/dev/null`;
    put(home(), "bin/ari", `${runner} '${join(checkout, "packages/ariadne/src/cli.ts")}' "$@"\n`, true);
    put(home(), "bin/person", `${runner} '${Bun.main}' '${checkout}' story-person "$@"\n`, true);
    const story = [join(import.meta.dir, "queue-story.sh"), "utf8"] as const;
    const script = `${readFileSync(...story)}\n${inputs[0]}`;
    const ran = Bun.spawnSync(["sh", "-c", script, "story"], { cwd: home(), env: process.env, stderr: "inherit" });
    const names = ["perl", join(import.meta.dir, "queue-story.pl"), home(), hostname()];
    const told = Bun.spawnSync(names, { stderr: "inherit", stdin: ran.stdout });
    return `${told.stdout.toString()}exit ${ran.exitCode}`;
  },
  "story-person": async () => {
    requireOwnHome(process.env.HOME ?? "");
    requireInside(process.env.HOME ?? "", home());
    await answersKeepTheirQuestion();
    const { trustConfig } = await agentActs();
    const { amendTask, approveStage, resolveTask } = await loadSource("services/workflow.ts");
    const [act = "", id = "", text = ""] = inputs;
    const acts: Record<string, () => unknown> = {
      accept: () => amendTask(home(), id, text, { signer: null }),
      answer: () => resolveTask(home(), id, text, { signer: null }),
      approve: () => approveStage(home(), id, "A person", { signer: null }),
      trust: () => trustConfig?.(home()),
    };
    if (watchActs[act]) return await watchActs[act](home(), id);
    if (!acts[act]) throw new Error(`A person has no act ${act}`);
    await acts[act]();
    return "";
  },
  "worker-environment": async () => {
    const { workerEnvironment } = await loadSource("services/run-worker-process.ts");
    const { stableLine } = await loadSource("domain/json.ts");
    for (const name of Object.keys(process.env)) delete process.env[name];
    Object.assign(process.env, input(0));
    return stableLine(workerEnvironment()).trimEnd();
  },
  "make-dirs": () => {
    const root = join(home(), "ts");
    requireInside(home(), root);
    return inputLines((path: string) => {
      try {
        mkdirSync(`${root}/${path}`, { recursive: true });
        return "made";
      } catch (error) {
        return (error as Error).message.replaceAll(root, "<dir>");
      }
    });
  },
  "run-overlap": async () => {
    const { globsMeet, staticPrefix, tasksConflict } = await loadSource("domain/run-overlap.ts");
    return inputLines(([scope, lock, other, otherLock]: string[]) => {
      const conflict = tasksConflict({ lock: [lock], scope: [scope] }, { lock: [otherLock], scope: [other] });
      return `${JSON.stringify(staticPrefix(scope ?? ""))} ${globsMeet(scope, other)} ${conflict}`;
    });
  },
  "queue-words": async () => {
    const { lastLines, reasonOf } = await queue("git");
    const kinds: Record<string, (...args: never[]) => unknown> = {
      lastLines,
      reasonOf: (message: string, hint: string) => reasonOf({ hint, message }),
    };
    return inputLines(([name, ...args]: [string, ...unknown[]]) => JSON.stringify(kinds[name]?.(...(args as never[]))));
  },
};
