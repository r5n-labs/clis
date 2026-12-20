import { closeSync, openSync, readSync } from "node:fs";
import { Exit, errorCode, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { agentRoles, MODEL_PLACEHOLDER, PROMPT_PLACEHOLDER } from "../domain/agents-config";
import { isModelName, MODEL_NAME_HINT, MODEL_NAME_RULE } from "../domain/model-name";
import type { AgentConfig, AgentRef, AgentRole, AriConfig } from "../domain/types";
import { escapeHidden } from "../domain/visible-text";
import { DETACHED_GIT_ENVIRONMENT } from "./git-environment";
import { haltIfInterrupted, onInterrupt } from "./interrupts";
import { groupAlive, signalGroup } from "./process-group";
import { type GroupIdentity, startToken } from "./process-identity";
import { OUTPUT_DRAIN_MS, type ProcessRecorder, type StdoutRoute, startFailed, startPump } from "./run-ledger/output";
import { RUN_VARIABLE } from "./run-marker";
import { settlesWithin } from "./runner";
import { requireTrustedConfig, type TrustContext } from "./trust/guard";

export type AgentInvocation = { name: string; config: AgentConfig; model: string | null; role: AgentRole };
export type AgentRequest = { agent?: string; model?: string; route: AgentRef | null; role: AgentRole };
export type AgentStdout = "inherit" | "stderr" | "capture" | "log";
export type AgentProcessOptions = {
  cwd: string;
  trust: TrustContext;
  stdout: AgentStdout;
  environment?: Record<string, string | undefined>;
  timeoutSeconds?: number;
  onSpawn?: (group: GroupIdentity) => void;
  recorder?: ProcessRecorder;
};
export type TrustCheck = (context: TrustContext, action: string) => Promise<void>;
export type TrustedProcessOptions = AgentProcessOptions & {
  action: string;
  reapGroup: boolean;
  stdin?: string;
  trustCheck?: TrustCheck;
  gentleStop?: boolean;
  maxCaptureBytes: number;
  startFailure: (program: string, cause: unknown) => Exit;
};
export type AgentProcessResult = { exitCode: number; timedOut: boolean; stdout: string; overflowed: boolean };

type CapturedOutput = { text: string; overflowed: boolean };
type Capture = { reader: ReadableStreamDefaultReader<Uint8Array>; done: Promise<CapturedOutput> };

const STDERR_DESCRIPTOR = 2;
const AGENT_GRACE_MS = 5000;
const GENTLE_STOP_MS = 2 * AGENT_GRACE_MS;
const GROUP_POLL_MS = 50;
const MS_PER_SECOND = 1000;
const MAX_TIMER_MS = 2_147_483_647;
const MAX_CAPTURE_BYTES = 1_048_576;
const NOTHING_CAPTURED: CapturedOutput = { overflowed: false, text: "" };
const ARGUMENTS_TOO_LONG = "E2BIG";
const PROGRAM_MISSING = "ENOENT";
const NOT_EXECUTABLE = "ENOEXEC";
const BROKEN_PIPE = "EPIPE";
const OPTION_PREFIX = "-";
const SHEBANG = "#!";
const HEAD_BYTES = 512;
const NUL_BYTE = 0;
const GATE_GONE = (): void => undefined;
const GATE_SHELL = "/bin/sh";
const GATE_NAME = "ari-agent";
const GATE_CLOSED_EXIT = 125;
const GATE_SCRIPT = `IFS= read -r _ || exit ${GATE_CLOSED_EXIT}; exec "$@" </dev/null`;
const GATE_LINE = "\n";
const ROUTES: Record<AgentStdout, StdoutRoute> = {
  capture: "capture",
  inherit: "stdout",
  log: "log",
  stderr: "stderr",
};
const UNPIPED: Record<AgentStdout, "inherit" | "pipe" | "ignore" | typeof STDERR_DESCRIPTOR> = {
  capture: "pipe",
  inherit: "inherit",
  log: "ignore",
  stderr: STDERR_DESCRIPTOR,
};
const PLACEHOLDERS = new RegExp(`${escaped(PROMPT_PLACEHOLDER)}|${escaped(MODEL_PLACEHOLDER)}`, "g");
const ABSOLUTE_PATH_HINT =
  ", and keep the directory of its program in an absolute entry of PATH (a review agent ignores the others)";
const BASE_ENVIRONMENT = [
  "HOME",
  "PATH",
  "USER",
  "LOGNAME",
  "SHELL",
  "TERM",
  "TMPDIR",
  "TZ",
  "LANG",
  "LC_ALL",
  "LC_CTYPE",
  "XDG_CONFIG_HOME",
  "XDG_DATA_HOME",
  "XDG_CACHE_HOME",
  "XDG_STATE_HOME",
];

export function selectAgent(config: AriConfig, request: AgentRequest): AgentInvocation {
  const name = request.agent ?? request.route?.agent;
  if (name === undefined) {
    throw new Exit(
      `No ${request.role} agent is chosen`,
      request.role === "task"
        ? "Pass --agent <name>, or set routing.default in .ari/config.json"
        : "Pass --agent <name>, or set routing.review or review.agent in .ari/config.json",
      FAILURE_EXIT_CODE,
      { tag: "NoAgentChosen" },
    );
  }
  const agent = config.agents[name];
  if (agent === undefined) {
    throw new Exit(
      `No agent "${name}" is configured`,
      `Run 'ari agents add <preset> --name ${name}', or add "agents": { "${name}": { "command": ["<binary>", "<non-interactive flag>", "{prompt}"] } } to .ari/config.json`,
      FAILURE_EXIT_CODE,
      { tag: "AgentNotConfigured" },
    );
  }
  if (!agentRoles(agent).includes(request.role)) {
    throw new Exit(
      `Agent "${name}" is not configured as a ${request.role} agent`,
      `Add "${request.role}" to agents.${name}.roles in .ari/config.json`,
      FAILURE_EXIT_CODE,
      { tag: "AgentRoleMismatch" },
    );
  }
  const routed = request.agent === undefined ? request.route?.model : undefined;
  const model = request.model ?? routed ?? agent.model ?? null;
  const invocation = { config: agent, model, name, role: request.role };
  agentArgv(invocation, "");
  return invocation;
}

export function agentArgv(invocation: AgentInvocation, prompt: string): string[] {
  const { config, model, name, role } = invocation;
  if (model !== null && !isModelName(model)) {
    throw new Exit(
      `The model "${escapeHidden(model)}" of agent "${name}" is not a model name`,
      `${MODEL_NAME_HINT}; ${MODEL_NAME_RULE}`,
      FAILURE_EXIT_CODE,
      { tag: "AgentModelInvalid" },
    );
  }
  const key = role === "review" && config.reviewCommand !== undefined ? "reviewCommand" : "command";
  const command = config[key] ?? config.command;
  const path = `agents.${name}.${key}`;
  if (!command.some((part) => part.includes(PROMPT_PLACEHOLDER))) {
    throw new Exit(
      `The command of agent "${name}" has no ${PROMPT_PLACEHOLDER} argument`,
      `Put ${PROMPT_PLACEHOLDER} where the agent takes its prompt in ${path}`,
      FAILURE_EXIT_CODE,
      { tag: "AgentCommandInvalid" },
    );
  }
  const takesModel = command.some((part) => part.includes(MODEL_PLACEHOLDER));
  if (takesModel && model === null) {
    throw new Exit(
      `Agent "${name}" needs a model for ${MODEL_PLACEHOLDER} in ${path}`,
      `Set agents.${name}.model, give a model in routing, or pass --model`,
      FAILURE_EXIT_CODE,
      { tag: "AgentCommandInvalid" },
    );
  }
  if (!takesModel && model !== null && config.modelFlag === undefined) {
    throw new Exit(
      `Agent "${name}" has no way to take the model "${model}"`,
      `Put ${MODEL_PLACEHOLDER} in ${path}, or set agents.${name}.modelFlag`,
      FAILURE_EXIT_CODE,
      { tag: "AgentCommandInvalid" },
    );
  }
  const argv = command.map((part) =>
    part.replaceAll(PLACEHOLDERS, (token) => (token === PROMPT_PLACEHOLDER ? prompt : (model ?? ""))),
  );
  const appended = !takesModel && model !== null && config.modelFlag !== undefined ? [config.modelFlag, model] : [];
  return [...argv, ...appended];
}

function escaped(text: string): string {
  return text.replace(/[{}]/g, (brace) => `\\${brace}`);
}

export function agentEnvironment(config: AgentConfig): Record<string, string | undefined> {
  if (config.inheritEnv === true) return { ...process.env, ...DETACHED_GIT_ENVIRONMENT, [RUN_VARIABLE]: undefined };
  return minimalEnvironment(config.env ?? []);
}

export function minimalEnvironment(names: readonly string[]): Record<string, string | undefined> {
  const wanted = [...BASE_ENVIRONMENT, ...names].filter(
    (name) => !(name in DETACHED_GIT_ENVIRONMENT) && name !== RUN_VARIABLE,
  );
  return Object.fromEntries(
    wanted.flatMap((name) => (process.env[name] === undefined ? [] : [[name, process.env[name]]])),
  );
}

export async function runAgentProcess(
  invocation: AgentInvocation,
  prompt: string,
  options: AgentProcessOptions,
): Promise<AgentProcessResult> {
  const argv = agentArgv(invocation, prompt);
  const { name } = invocation;
  return runTrustedProcess(argv, {
    ...options,
    action: `start the agent "${name}"`,
    gentleStop: invocation.role === "task",
    maxCaptureBytes: MAX_CAPTURE_BYTES,
    reapGroup: true,
    startFailure: (program, cause) => agentStartFailure(invocation, program, cause),
    timeoutSeconds: options.timeoutSeconds ?? invocation.config.timeoutSeconds,
  });
}

function agentStartFailure({ name, role }: AgentInvocation, program: string, cause: unknown): Exit {
  if ((cause as NodeJS.ErrnoException | null)?.code === ARGUMENTS_TOO_LONG) {
    return new Exit(
      `The prompt for agent "${name}" is too large to pass as an argument`,
      "Shorten the contract or the context pack, or lower knowledge.maxBytes in .ari/config.json",
      FAILURE_EXIT_CODE,
      { cause, tag: "PromptTooLarge" },
    );
  }
  return new Exit(
    `Agent "${name}" could not start: ${program}`,
    `Fix agents.${name}.command in .ari/config.json${role === "review" ? ABSOLUTE_PATH_HINT : ""}`,
    FAILURE_EXIT_CODE,
    { cause, tag: "AgentStartFailed" },
  );
}

export async function runTrustedProcess(argv: string[], options: TrustedProcessOptions): Promise<AgentProcessResult> {
  await (options.trustCheck ?? requireTrustedConfig)(options.trust, options.action);
  const recorded = options.recorder?.launch() ?? null;
  const started = performance.now();
  const spawned: { child: Bun.Subprocess | null } = { child: null };
  const release = onInterrupt(() => (spawned.child === null ? undefined : stopAgent(spawned.child)));
  const gated = options.onSpawn !== undefined && options.stdin === undefined;
  const child = (() => {
    try {
      return spawnProcess(gated ? gatedArgv(argv, options) : argv, options, recorded !== null, gated);
    } catch (error) {
      release();
      recorded?.log.close();
      recorded?.exit(startFailed(error));
      throw error;
    }
  })();
  spawned.child = child;
  const pump =
    recorded === null
      ? null
      : startPump(child, {
          log: recorded.log,
          maxCaptureBytes: options.maxCaptureBytes,
          parser: recorded.parser,
          route: ROUTES[options.stdout],
        });
  const identity =
    recorded === null && options.onSpawn === undefined
      ? null
      : { pgid: child.pid, pid: child.pid, start: startToken(child.pid) };
  const gentle = options.gentleStop === true;
  const stopping: { done: Promise<void> | null } = { done: null };
  const stop = (): Promise<void> => {
    stopping.done ??= gentle ? stopGroupGently(child.pid) : stopAgent(child);
    return stopping.done;
  };
  try {
    if (identity !== null) options.onSpawn?.(identity);
    if (gated) openGate(child);
  } catch (error) {
    signalGroup(child.pid, "SIGKILL");
    release();
    pump?.close();
    recorded?.exit({ ...startFailed(error), ...identity });
    throw error;
  }
  const deadline = { timedOut: false };
  const seconds = options.timeoutSeconds;
  const timer =
    seconds === undefined
      ? undefined
      : setTimeout(
          () => {
            deadline.timedOut = true;
            void stop();
          },
          Math.min(seconds * MS_PER_SECOND, MAX_TIMER_MS),
        );
  const capture = pump === null && options.stdout === "capture" ? startCapture(child, options.maxCaptureBytes) : null;
  const exitCode = await child.exited;
  const durationMs = Math.round(performance.now() - started);
  clearTimeout(timer);
  await haltIfInterrupted();
  if (options.reapGroup && gentle) await stop();
  if (options.reapGroup && !gentle) signalGroup(child.pid, "SIGKILL");
  release();
  if (pump !== null && recorded !== null) {
    const drained = await pump.drain();
    pump.close();
    recorded.exit({
      durationMs,
      error: null,
      exitCode,
      outputBytes: drained.outputBytes,
      pgid: identity?.pgid ?? child.pid,
      pid: child.pid,
      signal: child.signalCode === null ? null : String(child.signalCode),
      start: identity?.start ?? null,
      timedOut: deadline.timedOut,
      truncated: drained.truncated,
      usage: recorded.parser?.finish(exitCode) ?? null,
    });
    return { exitCode, overflowed: drained.overflowed, stdout: drained.stdout, timedOut: deadline.timedOut };
  }
  const { overflowed, text } = capture === null ? NOTHING_CAPTURED : await finishedCapture(capture);
  return { exitCode, overflowed, stdout: text, timedOut: deadline.timedOut };
}

function spawnProcess(argv: string[], options: TrustedProcessOptions, piped: boolean, gated: boolean): Bun.Subprocess {
  const chosen = UNPIPED[options.stdout];
  const input = options.stdin === undefined ? "ignore" : new TextEncoder().encode(options.stdin);
  try {
    return Bun.spawn(argv, {
      cwd: options.cwd,
      detached: true,
      env: options.environment,
      stderr: piped ? "pipe" : "inherit",
      stdin: gated ? "pipe" : input,
      stdout: piped ? "pipe" : chosen,
    });
  } catch (error) {
    throw options.startFailure(argv[0] ?? "", error);
  }
}

function gatedArgv(argv: string[], options: TrustedProcessOptions): string[] {
  const [program = "", ...rest] = argv;
  const path = options.environment === undefined ? process.env.PATH : options.environment.PATH;
  const resolved = Bun.which(program, { cwd: options.cwd, PATH: path ?? "" });
  if (resolved === null) throw options.startFailure(program, startError(`${program} was not found`, PROGRAM_MISSING));
  if (textWithoutShebang(resolved)) {
    throw options.startFailure(program, startError(`${program} is text without a #! line`, NOT_EXECUTABLE));
  }
  const target = program.startsWith(OPTION_PREFIX) ? resolved : program;
  return [GATE_SHELL, "-c", GATE_SCRIPT, GATE_NAME, target, ...rest];
}

function startError(message: string, code: string): Error {
  return Object.assign(new Error(message), { code });
}

function textWithoutShebang(path: string): boolean {
  const head = fileHead(path);
  if (head === null) return false;
  const shebang = new TextDecoder().decode(head.subarray(0, SHEBANG.length)) === SHEBANG;
  return !shebang && !head.includes(NUL_BYTE);
}

function fileHead(path: string): Uint8Array | null {
  try {
    const descriptor = openSync(path, "r");
    try {
      const head = new Uint8Array(HEAD_BYTES);
      return head.subarray(0, readSync(descriptor, head, 0, HEAD_BYTES, 0));
    } finally {
      closeSync(descriptor);
    }
  } catch {
    return null;
  }
}

function openGate(child: Bun.Subprocess): void {
  const gate = child.stdin;
  if (typeof gate !== "object" || gate === null) return;
  try {
    gate.write(GATE_LINE);
    void Promise.resolve(gate.end()).catch(GATE_GONE);
  } catch (error) {
    if (errorCode(error) !== BROKEN_PIPE) throw error;
  }
}

function startCapture(child: Bun.Subprocess, maxBytes: number): Capture | null {
  const stream = child.stdout;
  if (!(stream instanceof ReadableStream)) return null;
  const reader = stream.getReader();
  return { done: readCapture(reader, child.pid, maxBytes), reader };
}

async function readCapture(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  pid: number,
  maxBytes: number,
): Promise<CapturedOutput> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return { overflowed: false, text: decoded(chunks) };
    if (size + value.length > maxBytes) {
      signalGroup(pid, "SIGKILL");
      await reader.cancel();
      return { overflowed: true, text: decoded(chunks) };
    }
    chunks.push(value);
    size += value.length;
  }
}

async function finishedCapture(capture: Capture): Promise<CapturedOutput> {
  if (!(await settlesWithin(capture.done, OUTPUT_DRAIN_MS))) await capture.reader.cancel();
  return capture.done;
}

function decoded(chunks: readonly Uint8Array[]): string {
  return new TextDecoder().decode(Buffer.concat(chunks));
}

async function stopGroupGently(leader: number): Promise<void> {
  signalGroup(leader, "SIGTERM");
  const deadline = performance.now() + GENTLE_STOP_MS;
  while (groupAlive(leader) && performance.now() < deadline) await Bun.sleep(GROUP_POLL_MS);
  signalGroup(leader, "SIGKILL");
}

async function stopAgent(child: Bun.Subprocess): Promise<void> {
  signalGroup(child.pid, "SIGTERM");
  await Promise.race([child.exited, Bun.sleep(AGENT_GRACE_MS)]);
  signalGroup(child.pid, "SIGKILL");
}
