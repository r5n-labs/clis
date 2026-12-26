import fs from "node:fs";
import { userInfo } from "node:os";
import { join } from "node:path";
import {
  CLI_ENTRY,
  type CliRun,
  fixturePath,
  here,
  input,
  inputs,
  loadSource,
  plain,
  type Query,
  runCli,
  serveFiles,
  tagged,
  takeText,
  useStandIns,
} from "./reference-kit";

export type Step = [action: string, subject: string, text?: string];
type PolicyCase = { settings: unknown; steps: [alive: boolean, at: number][] };
type PassCase = { offlineAfterMs: number; once: boolean; steps: Step[] };
type Definition = { arguments: string[]; environment: Record<string, string>; label: string; logPath: string };
type ServiceCase = { action: string; answers: Record<string, [code: number, stderr: string]>; kind: string };
type Alert = { detail?: string; profile?: string; reason: string; runner?: string };
type Reasons = Record<string, { alert: Alert }>;

const START_MS = 1_700_000_000_000;
const MS_PER_SECOND = 1_000;
const MS_PER_MINUTE = 60 * MS_PER_SECOND;
const CHECK_INTERVAL_MS = 5 * MS_PER_MINUTE;
const RECONCILE_INTERVAL_MS = 60 * MS_PER_MINUTE;
const POLL_MS = 20;
const UID = 501;
const LABEL = "org.r5nlabs.hydra.0123abcd";
const HOME_DIR = ".hydra";
const ALERT_QUEUE = join(HOME_DIR, "alerts/queue.json");
const DAMAGED = "damaged";
const LONG_AGO = 1_577_900_000;
const HOST_LINE = /^host \S+/gm;
const TIME_LINE = /^time .*$/gm;
const RUNNERS = "runners";
const PROGRAMS = [
  `<string>${process.execPath}</string>\n    <string>${CLI_ENTRY}</string>`,
  `"${process.execPath}" "${CLI_ENTRY}"`,
];
const LOG_MARKS = /^[│▲●] *\n?/gm;
const PID = /\(pid \d+\)/;

const configPath = () => join(here(), HOME_DIR, "config.json");
const isPresent = (path: string) => fs.existsSync(join(here(), path));

function commandOf(pid: number): string {
  return Bun.spawnSync(["/bin/ps", "-o", "command=", "-p", String(pid)])
    .stdout.toString()
    .trim();
}

export function pidOf(id: string): number {
  const path = join(here(), RUNNERS, id, ".pid");
  return fs.existsSync(path) ? Number(fs.readFileSync(path, "utf8")) : 0;
}

function runs(id: string): boolean {
  const pid = pidOf(id);
  return pid > 0 && commandOf(pid).includes(here());
}

export async function endGroup(pid: number): Promise<void> {
  if (pid <= 0 || !commandOf(pid).includes(here())) return;
  process.kill(-pid, "SIGKILL");
  while (commandOf(pid).includes(here())) await Bun.sleep(POLL_MS);
}

async function startWorker(id: string): Promise<void> {
  const script = "setpgrp(0, 0); $0 = $ARGV[0]; sleep 60";
  const title = `${join(here(), RUNNERS, id)}/bin/Runner.Worker spawnclient`;
  const worker = Bun.spawn(["perl", "-e", script, title], { env: {}, stdio: ["ignore", "ignore", "ignore"] });
  while (!commandOf(worker.pid).startsWith(title)) await Bun.sleep(POLL_MS);
  fs.writeFileSync(`worker.${id}`, String(worker.pid));
}

function setDesired(id: string, desired: string): void {
  const config = JSON.parse(fs.readFileSync(configPath(), "utf8"));
  for (const entry of config.runners) if (entry.id === id) entry.desired = desired;
  fs.writeFileSync(configPath(), JSON.stringify(config));
}

export const preparations: Record<string, (subject: string, text: string) => Promise<void> | void> = {
  busy: startWorker,
  cwd: (subject) => process.chdir(join(here(), subject)),
  desire: setDesired,
  hold: (id) => {
    fs.mkdirSync(join(here(), HOME_DIR, "supervisor"), { recursive: true });
    fs.writeFileSync(join(here(), HOME_DIR, "supervisor/.pid"), String(pidOf(id)));
  },
  idle: async (id) => endGroup(Number(fs.readFileSync(join(here(), `worker.${id}`), "utf8"))),
  kill: async (id) => endGroup(pidOf(id)),
  put: (subject, text) => {
    fs.mkdirSync(join(here(), subject, ".."), { recursive: true });
    fs.writeFileSync(join(here(), subject), text.replaceAll("<root>", here()));
  },
  old: (subject) => fs.utimesSync(join(here(), subject), LONG_AGO, LONG_AGO),
  secret: (subject, text) => {
    fs.mkdirSync(join(here(), subject, ".."), { recursive: true });
    fs.writeFileSync(join(here(), subject), text);
    fs.chmodSync(join(here(), subject), 0o600);
  },
  take: (subject) => fs.rmSync(join(here(), subject), { force: true, recursive: true }),
  tool: (subject, text) => fs.writeFileSync(join(here(), subject), text.replaceAll("<root>", here()), { mode: 0o755 }),
};

function raisedAlerts(): string[] {
  const text = takeText(ALERT_QUEUE);
  if (text === DAMAGED) return ["the queue is damaged"];
  const reasons: Reasons = text === "" ? {} : JSON.parse(text).reasons;
  return Object.entries(reasons).map(([key, { alert }]) => `alert ${key} ${alert.runner ?? ""}: ${alert.detail ?? ""}`);
}

export const sentTexts = () =>
  takeText("sent").replaceAll(HOST_LINE, "host <host>").replaceAll(TIME_LINE, "time <time>");

export function fleet(): string {
  const ids = fs.existsSync(join(here(), RUNNERS)) ? fs.readdirSync(join(here(), RUNNERS)).sort() : [];
  return ids.map((id) => `${id} ${runs(id) ? "up" : "down"}`).join(", ");
}

function serviceOutcome({ exitCode, stderr, stdout }: CliRun): string[] {
  const { adopted, error, label, path, removed } = JSON.parse(stdout);
  if (error) return [tagged(error).replace(PID, "(pid <pid>)")];
  const said = stderr.replaceAll(LOG_MARKS, "").trim();
  return [plain([label, path, JSON.stringify(adopted ?? removed)].join(" ")), ...(exitCode === 0 ? [] : [plain(said)])];
}

const serviceCalls = () => takeText("service.calls");

function serviceFiles(): string {
  return ["Library/LaunchAgents", ".config/systemd/user"]
    .filter(isPresent)
    .flatMap((directory) => fs.readdirSync(directory).map((name) => join(directory, name)))
    .map((path) => {
      const mode = (fs.statSync(path).mode % 0o1000).toString(8);
      const text = fs.readFileSync(path, "utf8").replaceAll(fixturePath(), "<path>");
      return `${path} ${mode}\n${plain(PROGRAMS.reduce((left, program) => left.replace(program, "<program>"), text))}\n`;
    })
    .join("");
}

export function recordedStates(): string {
  if (!fs.existsSync(configPath())) return "";
  const { runners = [] } = JSON.parse(fs.readFileSync(configPath(), "utf8"));
  return runners.map(({ desired, id }: { desired?: string; id: string }) => `${id} ${desired ?? "-"}`).join(", ");
}

export const supervisorQueries: Record<string, Query> = {
  comparison: async () => {
    const { compareRunners } = await loadSource("reconcile/compare.ts");
    const { elsewhere, protectedNames, ...given } = input(0);
    const rows = compareRunners({ ...given, elsewhere: new Set(elsewhere), protectedNames: new Set(protectedNames) });
    return rows
      .map(({ github, keep, local, placement }: Record<string, { id?: number | string }> & { keep?: string[] }) =>
        [placement, local?.id ?? "-", github?.id ?? "-", ...(keep ?? [])].join(" "),
      )
      .join("\n");
  },
  "name-order": () =>
    (input(0) as string[]).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).join("\n"),
  passes: async () => {
    const { supervise } = await loadSource("supervisor/index.ts");
    const { offlineAfterMs, once, steps } = input(0) as PassCase;
    const server = serveFiles();
    useStandIns(server.port);
    const clock = { at: START_MS };
    const lines: string[] = [];
    const said: string[] = [];
    const queue = [...steps];
    const controller = new AbortController();
    const advance = async (): Promise<void> => {
      while (queue.length > 0) {
        const [action, subject, text = ""] = queue.shift() as Step;
        if (action === "pass") {
          clock.at = START_MS + Number(subject);
          lines.push(`# pass ${subject}`);
          return;
        }
        await preparations[action]?.(subject, text);
      }
      controller.abort();
    };
    const report = (): void => {
      const seen = [...said.splice(0).map(plain), ...raisedAlerts()].map((line) => `${line}\n`).join("");
      lines.push(`${takeText("requests")}${seen}${sentTexts()}${fleet()}`);
    };
    await advance();
    while (!controller.signal.aborted) {
      await supervise({
        checkIntervalMs: CHECK_INTERVAL_MS,
        emit: (line: string) => said.push(line),
        home: join(here(), HOME_DIR),
        intervalMs: 1,
        now: () => clock.at,
        offlineAfterMs,
        once,
        reconcileIntervalMs: RECONCILE_INTERVAL_MS,
        signal: controller.signal,
        sleep: async () => {
          report();
          await advance();
        },
      });
      if (!once) break;
      report();
      await advance();
    }
    for (const id of fs.readdirSync(join(here(), RUNNERS))) await endGroup(pidOf(id));
    await server.stop(true);
    return lines.join("\n");
  },
  "restart-policy": async () => {
    const { DEFAULT_RESTART, FRESH_TRACK, observe } = await loadSource("supervisor/policy.ts");
    return (input(0) as PolicyCase[])
      .map(({ settings, steps }) => {
        let known = FRESH_TRACK;
        const lines = steps.map(([alive, at]) => {
          const { track, verdict } = observe(known, alive, at, settings ?? DEFAULT_RESTART);
          known = track;
          const { crashLoopUntil = null, failures, nextAttemptAt, restarts, upSince = null } = track;
          return JSON.stringify([verdict, failures, nextAttemptAt, restarts, crashLoopUntil, upSince]);
        });
        return lines.join("\n");
      })
      .join("\n\n");
  },
  "service-calls": async () => {
    const control = await loadSource("service/control.ts");
    const actions: Record<string, (target: unknown, run: unknown) => Promise<unknown>> = {
      load: control.loadService,
      loaded: control.isLoaded,
      reload: control.reloadAfterRemoval,
      unload: control.unloadService,
    };
    const lines: string[] = [];
    for (const { action, answers, kind } of input(0) as ServiceCase[]) {
      lines.push(`# ${kind} ${action}`);
      const run = async (command: string[]) => {
        lines.push(command.join(" "));
        const verb = command.find((word) => word in answers) ?? "";
        const [exitCode, stderr] = answers[verb] ?? [0, ""];
        return { exitCode, stderr, stdout: "" };
      };
      const target = { kind, label: LABEL, path: `/u/${LABEL}`, uid: UID };
      lines.push(await actions[action]?.(target, run).then((done) => JSON.stringify(done ?? "ok"), tagged));
    }
    return lines.join("\n");
  },
  "service-courses": async () => {
    const { platform, steps } = input(0) as { platform: string; steps: Step[] };
    const lines: string[] = [];
    for (const [action, subject, text = ""] of steps) {
      if (action !== "install" && action !== "uninstall") {
        await preparations[action]?.(subject, text);
        continue;
      }
      const ran = await runCli(["service", action, "--yes", "--json"], { HYDRA_REFERENCE_PLATFORM: platform });
      lines.push(`# ${action}`, ...serviceOutcome(ran), `${serviceCalls()}${serviceFiles()}${recordedStates()}`);
    }
    return lines.join("\n").replaceAll(`gui/${userInfo().uid}`, "gui/<uid>");
  },
  "service-definitions": async () => {
    const { render } = await loadSource("service/definition.ts");
    const definition = input(0) as Definition;
    return ["launchd", "systemd"]
      .flatMap((kind) => [false, true].map((daemon) => render(kind, definition, { daemon })))
      .join("\n---\n");
  },
  "service-places": async () => {
    const places = await loadSource("service/definition.ts");
    const [home = "", userHome = "", env = "{}"] = inputs;
    const label = places.serviceLabel(home, join(userHome, HOME_DIR));
    return [
      label,
      places.servicePlacement("launchd", label, userHome).path,
      places.servicePlacement("systemd", label, userHome).path,
      places.daemonPath(label),
      places.supervisorLogPath(home),
      JSON.stringify(
        Object.entries(places.serviceEnvironment(JSON.parse(env), userHome)).sort(([a], [b]) =>
          (a as string).localeCompare(b as string),
        ),
      ),
    ].join("\n");
  },
  "service-tool-missing": async () => {
    const { runCommand } = await loadSource("service/control.ts");
    process.env.PATH = join(here(), "bin");
    return runCommand([`${here()}/bin/launchctl`]).then(() => "ran", tagged);
  },
  "hold-supervisor-lock": async () => {
    const { acquireSupervisorLock } = await loadSource("supervisor/lock.ts");
    const release = await acquireSupervisorLock(join(here(), HOME_DIR));
    fs.writeFileSync(join(here(), "held"), String(process.pid));
    while (isPresent("held")) await Bun.sleep(POLL_MS);
    await release();
    return "released";
  },
  "take-supervisor-lock": async () => {
    const { acquireSupervisorLock } = await loadSource("supervisor/lock.ts");
    const path = join(here(), HOME_DIR, "supervisor/.pid");
    try {
      const release = await acquireSupervisorLock(join(here(), HOME_DIR));
      const own = fs.readFileSync(path, "utf8") === String(process.pid);
      const files = fs.readdirSync(join(here(), HOME_DIR, "supervisor"));
      const mode = (fs.statSync(join(here(), HOME_DIR, "supervisor")).mode % 0o1000).toString(8);
      await release();
      return ["taken", own, files, mode, fs.existsSync(path)].join(" ");
    } catch (error) {
      return tagged(error).replace(PID, "(pid <pid>)");
    }
  },
};
