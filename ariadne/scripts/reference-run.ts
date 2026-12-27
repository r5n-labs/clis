import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { checkout, input, inputFile, inputLines, inputs, loadSource, plain, type Query } from "./reference-kit";

type Request = Record<string, unknown> & { role: string };
type Fields = Record<string, unknown> & { command: string[] };
type ProcessCase = {
  argv: string[];
  stdout: string;
  stdin?: string;
  seconds?: number;
  gentle?: boolean;
  most?: number;
  held?: boolean | "fails" | "waits";
  taken?: boolean;
  vars?: Record<string, string>;
  recorder?: "task" | "review" | "notify";
  usage?: string;
  tooLong?: boolean;
  cwd?: string;
};
type StoppedCase = ProcessCase & { signal: NodeJS.Signals; sign: string };

const RUN = "2026-01-05-120000";
const LARGE_CAPTURE = 1_048_576;
const PERMISSIONS = 0o777;
const SHOWN_TAIL = 60;
const POLL_MS = 20;
const SETTLING_MS = 500;
const UNSTABLE = new Set(["at", "durationMs", "pgid", "pid", "start"]);
const bytesOf = (hex: string) => new Uint8Array(Buffer.from(hex, "hex"));
const caseRoot = (index: number) => join(process.cwd(), `case-${index}`);
const clock = () => "2026-01-05T12:00:00.000Z";

const agentProcess = () => loadSource("services/agent-process.ts");
const ledgers = () => loadSource("services/run-ledger/ledger.ts");
const turns = () => loadSource("services/run-ledger/turns.ts");
const queuePaths = () => loadSource("services/run-queue/paths.ts");

type Shown = (line: Record<string, unknown>) => string;

export async function lineShown(): Promise<Shown> {
  const { stableLine } = await loadSource("domain/json.ts");
  return (line) => stableLine(steady(line)).trimEnd();
}

function steady(line: Record<string, unknown>): Record<string, unknown> {
  const ended = typeof line.exitCode === "number";
  const shown = Object.entries(line).map(([key, value]) => [
    key,
    UNSTABLE.has(key) && value !== null && (ended || value !== 0) ? `a ${typeof value}` : value,
  ]);
  return Object.fromEntries(shown);
}

function filesUnder(directory: string, from = ""): string[] {
  return readdirSync(join(directory, from), { withFileTypes: true })
    .sort((one, other) => (one.name < other.name ? -1 : 1))
    .flatMap((entry) => {
      const path = join(from, entry.name);
      const mode = (statSync(join(directory, path)).mode & PERMISSIONS).toString(8);
      return entry.isDirectory() ? [`${path}/ ${mode}`, ...filesUnder(directory, path)] : [`${path} ${mode}`];
    });
}

function failure(error: unknown): string {
  if (!(error instanceof Error)) throw error;
  const { _tag = "", hint = "" } = error as Error & { _tag?: string; hint?: string };
  const cause = error.cause instanceof Error ? error.cause.message : "";
  return `${_tag} ${error.message} | ${hint} | ${cause}`;
}

function tagged(run: () => unknown): string {
  try {
    return JSON.stringify(run());
  } catch (error) {
    return failure(error);
  }
}

async function messageOf(run: () => Promise<string>): Promise<string> {
  try {
    return await run();
  } catch (error) {
    return failure(error);
  }
}

async function runCase(given: ProcessCase, root: string): Promise<string> {
  const { runTrustedProcess } = await agentProcess();
  const { notifyRecorder } = await loadSource("services/run-ledger/notify-log.ts");
  const { runLedger, reviewRecorder, taskRecorder } = await ledgers();
  const { pathsUnder } = await loadSource("services/run-queue/paths.ts");
  mkdirSync(root);
  const paths = pathsUnder(root, root);
  const ledger = runLedger(paths, RUN, "task-a", clock);
  const fields = { agent: "stand-in", attempts: 1, command: ["{prompt}"], cwd: root, model: null, stage: "implement" };
  const recorders = {
    notify: () => notifyRecorder(paths, RUN, "[ari] heading"),
    review: () => reviewRecorder(ledger, fields),
    task: () =>
      taskRecorder(ledger, fields, given.usage ?? null, (n: number) => {
        ledger.turn = n;
      }),
  };
  const { processLogPath, runLogDirectory } = await queuePaths();
  if (given.taken === true) {
    mkdirSync(runLogDirectory(paths, RUN), { recursive: true });
    writeFileSync(processLogPath(paths, RUN, "task-a", 1, given.recorder === "review"), "taken");
  }
  const told: string[] = [];
  const said = await messageOf(async () => {
    const result = await runTrustedProcess(given.argv, {
      action: "start a stand-in",
      cwd: given.cwd ?? root,
      environment: given.vars ?? { PATH: process.env.PATH },
      gentleStop: given.gentle,
      maxCaptureBytes: given.most ?? LARGE_CAPTURE,
      reapGroup: true,
      recorder: given.recorder === undefined ? undefined : recorders[given.recorder](),
      startFailure: startFailureOf(given.tooLong === true),
      stdin: given.stdin,
      stdout: given.stdout,
      timeoutSeconds: given.seconds,
      trust: { config: {}, root },
      trustCheck: async (_: unknown, action: string) => told.push(action),
      ...(given.held === undefined ? {} : { onSpawn: spawnedOf(given.held, told, root) }),
    });
    return JSON.stringify([result.exitCode, result.timedOut, result.stdout, result.overflowed]);
  });
  return [said, told.join(" "), JSON.stringify([ledger.turn, ledger.reviews]), await traces(given, root)].join("\n");
}

async function traces(given: ProcessCase, root: string): Promise<string> {
  const { notifyLogPath, pathsUnder, processLogPath } = await queuePaths();
  const { readLines, turnsFile } = await turns();
  const paths = pathsUnder(root, root);
  const lines = readLines(turnsFile(paths, RUN)).map(await lineShown());
  const log =
    given.recorder === "notify"
      ? notifyLogPath(paths, RUN)
      : processLogPath(paths, RUN, "task-a", 1, given.recorder === "review");
  const logged = given.recorder === undefined ? "no log" : JSON.stringify(readFileSync(log, "utf8"));
  return [...lines, logged, ...filesUnder(root)].join("\n");
}

function alone(given: ProcessCase, root: string): string[] {
  const reference = [process.execPath, "--no-env-file", "--config=/dev/null", Bun.main, checkout];
  return [...reference, "agent-alone", JSON.stringify(given), root];
}

async function stopped(given: StoppedCase, root: string): Promise<string> {
  const child = Bun.spawn(alone(given, root), { stderr: "ignore", stdin: "ignore", stdout: "ignore" });
  while (!existsSync(join(root, given.sign))) await Bun.sleep(POLL_MS);
  child.kill(given.signal);
  await child.exited;
  await Bun.sleep(SETTLING_MS);
  return [String(child.exitCode ?? child.signalCode), await traces(given, root)].join("\n");
}

function startFailureOf(tooLong: boolean) {
  return (program: string, cause: unknown) => {
    const code = (cause as { code?: string }).code;
    const message = tooLong && code === "E2BIG" ? "It is too long" : `It did not start: ${program}`;
    return Object.assign(new Error(message, { cause }), { _tag: "Refused", hint: "Look at it" });
  };
}

function spawnedOf(held: boolean | "fails" | "waits", told: string[], root: string) {
  return (identity: { pgid: number; pid: number; start: string | null }) => {
    told.push(`held ${identity.pid === identity.pgid} ${identity.start !== null}`);
    if (held === "fails") throw new Error("the lease could not be written");
    if (held !== "waits") return;
    writeFileSync(join(root, "held"), `${identity.pid}\n`);
    while (!existsSync(join(root, "go"))) Bun.sleepSync(POLL_MS);
  };
}

export const runQueries: Record<string, Query> = {
  "agent-alone": async () => {
    process.stderr.write(await runCase(input(0) as ProcessCase, inputs[1] ?? ""));
    return "";
  },
  "agent-argvs": async () => {
    const { agentArgv, selectAgent } = await agentProcess();
    return inputLines(([agents, request, prompt]: [Record<string, unknown>, Request, string]) =>
      tagged(() => {
        const { model, name, ...chosen } = selectAgent({ agents }, request);
        return [name, model, chosen.role, agentArgv({ ...chosen, model, name }, prompt)];
      }),
    );
  },
  "agent-environments": async () => {
    const { agentEnvironment, minimalEnvironment, runTrustedProcess } = await agentProcess();
    const { withAbsolutePath } = await loadSource("services/absolute-path.ts");
    const [program, own, cases] = input(0) as [string[], Record<string, string>, [string, string[] | null][]];
    const given = { ...process.env };
    for (const name of Object.keys(given)) delete process.env[name];
    Object.assign(process.env, own);
    const lines: string[] = [];
    for (const [kind, names] of cases) {
      const asked = names === null ? {} : { env: names };
      const inherits = kind === "unset" ? {} : { inheritEnv: kind === "all" };
      const chosen =
        kind === "minimal" ? minimalEnvironment(names ?? []) : agentEnvironment({ command: [], ...asked, ...inherits });
      const environment = kind === "review" ? withAbsolutePath(chosen) : chosen;
      const result = await runTrustedProcess(program, {
        action: "",
        cwd: process.cwd(),
        environment,
        maxCaptureBytes: LARGE_CAPTURE,
        reapGroup: true,
        startFailure: (_: string, cause: unknown) => cause,
        stdout: "capture",
        trustCheck: async () => {},
      });
      lines.push(result.stdout.trimEnd());
    }
    return lines.join("\n");
  },
  "agent-processes": async () => {
    const cases = JSON.parse(inputFile(0)) as ProcessCase[];
    const shown: string[] = [];
    for (const [index, given] of cases.entries()) shown.push(`-- ${index}`, await runCase(given, caseRoot(index)));
    return plain(shown.join("\n"));
  },
  "agent-routes": async () => {
    const cases = input(0) as ProcessCase[];
    const shown = cases.map((given, index) => {
      const ran = Bun.spawnSync(alone(given, caseRoot(index)), { stdin: "ignore" });
      return [`-- ${index} ${ran.exitCode}`, JSON.stringify(ran.stdout.toString()), ran.stderr.toString()].join("\n");
    });
    return plain(shown.join("\n"));
  },
  "agent-signals": async () => {
    const cases = input(0) as StoppedCase[];
    const shown = await Promise.all(cases.map((given, index) => stopped(given, caseRoot(index))));
    return plain(shown.map((text, index) => `-- ${index} ${text}`).join("\n"));
  },
  "ledger-files": async () => {
    const { readLines, openTaskTurn } = await turns();
    const { stableLine } = await loadSource("domain/json.ts");
    const file = join(process.cwd(), "turns.jsonl");
    return inputLines((hex: string) => {
      writeFileSync(file, bytesOf(hex));
      const lines = readLines(file);
      return stableLine([lines, openTaskTurn(lines, "a")?.n ?? null]).trimEnd();
    });
  },
  "ledger-totals": async () => {
    const { interruptedLog, taskTotals, totalsLines } = await loadSource("services/run-ledger/totals.ts");
    const { pathsUnder } = await queuePaths();
    const { turnsFile } = await turns();
    const root = join(process.cwd(), "typescript");
    const paths = pathsUnder(root, root);
    mkdirSync(paths.turns, { recursive: true });
    const lines = inputLines(([hex, unavailable]: [string, boolean]) => {
      writeFileSync(turnsFile(paths, RUN), bytesOf(hex));
      const interrupted = interruptedLog(paths, RUN, "a");
      const totals = { ...taskTotals(paths, RUN, "a", unavailable), interruptedLog: interrupted };
      return JSON.stringify([totals, totalsLines(totals)]);
    });
    return plain(lines);
  },
  "ledger-writes": async () => {
    const { closeOpenReviews, recordSettled, reviewRecorder, runLedger, taskRecorder } = await ledgers();
    const { pathsUnder } = await queuePaths();
    const { turnsFile } = await turns();
    const root = join(process.cwd(), "typescript");
    const paths = pathsUnder(root, root);
    const [before, fields, settled] = input(0) as [string, Fields, Record<string, unknown>[]];
    mkdirSync(paths.turns, { recursive: true });
    chmodSync(paths.turns, PERMISSIONS);
    writeFileSync(turnsFile(paths, RUN), before);
    const ledger = runLedger(paths, RUN, "task-a", clock);
    const nothing = {
      error: null,
      exitCode: 0,
      pgid: 5,
      pid: 5,
      signal: null,
      start: "x",
      timedOut: false,
      truncated: false,
    };
    const end = { ...nothing, durationMs: 4, outputBytes: 9, usage: null };
    const work = () =>
      taskRecorder(ledger, fields, null, (n: number) => {
        ledger.turn = n;
      }).launch();
    const task = work();
    const first = reviewRecorder(ledger, fields).launch();
    first.exit(end);
    reviewRecorder(ledger, { ...fields, agent: "judge", model: "m-1" }).launch();
    closeOpenReviews(ledger, ledger.turn);
    task.exit({ ...end, exitCode: 143, signal: "SIGTERM", timedOut: true });
    for (const item of settled) recordSettled(ledger, item);
    work();
    return plain(
      [
        JSON.stringify([ledger.turn, ledger.reviews]),
        readFileSync(turnsFile(paths, RUN), "utf8"),
        ...filesUnder(root),
      ].join("\n"),
    );
  },
  "log-writes": async () => {
    const { openLog } = await loadSource("services/run-ledger/output.ts");
    return (input(0) as [string, number][][])
      .map((acts, index) => {
        const path = join(process.cwd(), `typescript-${index}.log`);
        const log = openLog(path);
        for (const [text, count] of acts) {
          if (count === 0) log.note(text);
          else log.write(new TextEncoder().encode(text.repeat(count)));
        }
        log.close();
        const bytes = readFileSync(path);
        return JSON.stringify([bytes.length, log.cut(), bytes.subarray(-SHOWN_TAIL).toString()]);
      })
      .join("\n");
  },
  "totals-lines": async () => {
    const { totalsLines } = await loadSource("services/run-ledger/totals.ts");
    return inputLines((totals: unknown) => JSON.stringify(totalsLines(totals)));
  },
  usages: async () => {
    const { usageParser } = await loadSource("services/run-ledger/usage.ts");
    return inputLines(([parser, chunks, exitCode]: [string, string[], number]) => {
      const reader = usageParser(parser);
      for (const chunk of chunks) reader.feed(bytesOf(chunk));
      return JSON.stringify(reader.finish(exitCode));
    });
  },
};
