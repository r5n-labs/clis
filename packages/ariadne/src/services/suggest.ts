import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { Exit, type Suggestion } from "@r5n/cli-core";
import { version } from "../../package.json";
import { acceptCommand, answerCommand, startCommand } from "../domain/commands";
import { compareStrings } from "../domain/compare";
import { type InvalidTask, nextAction } from "../domain/next";
import { availablePacks } from "../domain/packs";
import type { AriConfig, NextAction, Pack, Task } from "../domain/types";
import { AGENTS_FILE, agentsBlockText, BLOCK_BEGIN } from "./agents-md";
import {
  AUTO_MEMORY_INSTALL_COMMAND,
  AUTO_MEMORY_VARIABLE,
  type AutoMemoryDecision,
  type AutoMemorySettings,
  decideAutoMemory,
  installDecides,
  LOCAL_SETTINGS,
  PROJECT_SETTINGS,
  userSettings,
} from "./doctor/auto-memory";
import { contractDrift } from "./hooks/active";
import { HOOK_ADAPTERS } from "./hooks/adapters";
import { agentHooksText, hooksInText } from "./hooks/install";
import { type JsonObject, parseJsonObject } from "./hooks/settings-file";
import { AUTO_MEMORY_KEY } from "./hooks/settings-keys";
import type { HookAdapter } from "./hooks/types";
import { HOOK_READERS } from "./install/planner";
import { detectLegacy, type LegacyFindings, legacyReason, legacyUninstallCommand } from "./legacy/detect";
import { localDirectoryIn } from "./local-knowledge";
import { IMPORT_COMMAND, importHint } from "./memory-import/status";
import { SUGGEST_MAX_BYTES, SUGGEST_MAX_FILE_BYTES, SUGGEST_MAX_REASON, SUGGEST_MAX_TASKS } from "./read-caps";
import { REPORT_DIRECTORY, RUN_DIRECTORY } from "./run-queue/paths";
import { newestReportFile, parseReportText, tasksWaitingForPeople } from "./run-queue/report";
import { runSetupProbes, USER_SETUP } from "./setup-check/check";
import {
  ACTIVE_FILE,
  ARI_DIRECTORY,
  CONFIG_PATH,
  CONTRACT_EXTENSION,
  contractFile,
  isTaskId,
  listTasks,
  packFile,
  projectPackNames,
  RECORD_EXTENSION,
  readActive,
  readConfig,
  readProjectPack,
  readTask,
  recordFile,
  STATE_DIRECTORY,
  TASKS_DIRECTORY,
} from "./store";
import { needsTrust, trustedByEnvironment, trustStatus } from "./trust/status";
import { availableText, updateNotice } from "./update/notice";

type Row = Suggestion | null;
type Locations = { state: string; mainCheckout: string; common: string };
type Loaded<T> = { kind: "ok"; value: T } | { kind: "broken"; reason: string } | { kind: "skipped" };
type ProjectPacks = { packs: Pack[]; bytes: number };
type HookFinding = { adapter: HookAdapter; state: "missing" | "outdated" };

const MAX_SUGGESTIONS = 3;
const GIT_ENTRY = ".git";
const GIT_FILE_PREFIX = "gitdir:";
const COMMON_DIRECTORY_FILE = "commondir";
const LOCATION_VARIABLES = ["GIT_DIR", "GIT_WORK_TREE"] as const;
const COMMON_VARIABLE = "GIT_COMMON_DIR";
const ELLIPSIS = "…";
const OCCUPYING: ReadonlySet<string> = new Set(["active", "blocked"]);
const CLAUDE = "claude";
const SKIPPED: Loaded<never> = { kind: "skipped" };
const SKIPPED_POINTER = Symbol("skipped");

export function suggestions(cwd: string, environment: NodeJS.ProcessEnv = process.env): Suggestion[] {
  const root = LOCATION_VARIABLES.some((name) => environment[name]) ? null : repositoryRoot(cwd);
  const legacy = [...(root === null ? [] : [legacyRow(root, "project")]), legacyRow(homedir(), "user")];
  const project = root === null || environment[COMMON_VARIABLE] ? [] : projectRows(root, environment);
  const user = attempt(() => userRow(environment));
  const seen = new Set<string>();
  return [...legacy, user, ...project, attempt(() => updateRow(environment))]
    .filter((row): row is Suggestion => {
      if (row === null || seen.has(row.command)) return false;
      seen.add(row.command);
      return true;
    })
    .slice(0, MAX_SUGGESTIONS);
}

function updateRow(environment: NodeJS.ProcessEnv): Row {
  const notice = updateNotice(version, environment);
  return notice === null ? null : suggestion(notice.command, availableText(notice));
}

function legacyRow(base: string, scope: LegacyFindings["scope"]): Row {
  return attempt(() => {
    const findings = detectLegacy(base, scope);
    const command = legacyUninstallCommand(findings);
    return command === null ? null : suggestion(command, legacyReason(findings));
  });
}

function userRow(environment: NodeJS.ProcessEnv): Row {
  const [first] = runSetupProbes({ agent: null, env: environment, workspace: null }, USER_SETUP).findings;
  return first === undefined ? null : suggestion(first.command, first.problem);
}

function projectRows(root: string, environment: NodeJS.ProcessEnv): Row[] {
  if (!existsSync(join(root, ARI_DIRECTORY))) return [suggestion("ari install", "set up ari here: .ari/ is missing")];
  const locations = attempt(() => gitLocations(root));
  const config = load(() => readConfigWithin(root));
  if (config.kind !== "ok") return config.kind === "broken" ? [suggestion("ari doctor", config.reason)] : [];
  const packs = load(() => readPacksWithin(root));
  const state =
    packs.kind === "broken"
      ? suggestion("ari doctor", packs.reason)
      : packs.kind === "ok" && locations !== null
        ? attempt(() => stateRow(root, locations.state, config.value, packs.value))
        : null;
  return [
    state,
    locations === null ? null : attempt(() => reportRow(locations.common)),
    attempt(() => blockRow(root)),
    attempt(() => hooksRow(root)),
    packs.kind === "ok" ? attempt(() => trustRow(root, config.value, environment)) : null,
    locations === null ? null : attempt(() => autoMemoryRow(root, locations.mainCheckout, environment)),
    locations === null ? null : attempt(() => importRow(root, locations, environment)),
  ];
}

function importRow(root: string, locations: Locations, environment: NodeJS.ProcessEnv): Row {
  const input = {
    capped: true,
    environment,
    local: localDirectoryIn(locations.common),
    mainCheckout: locations.mainCheckout,
    root,
  };
  const pending = importHint(input, () => autoMemoryDecision(root, locations.mainCheckout, environment).off);
  if (pending === null) return null;
  return suggestion(IMPORT_COMMAND, `Claude Code's auto memory holds ${pending} file(s) that ari has not imported`);
}

function stateRow(root: string, state: string, config: AriConfig, projectPacks: ProjectPacks): Row {
  const packs = availablePacks(projectPacks.packs);
  const pointed = pointedTask(root, state, config);
  if (pointed === SKIPPED_POINTER) return null;
  if (pointed !== null) {
    const drift = contractDrift(pointed.task, pointed.contractText);
    const id = pointed.task.contract.id;
    if (drift !== null) {
      return suggestion(
        acceptCommand(id),
        `the contract changed since it was frozen: a person accepts it, or restore ${contractFile(id)}`,
      );
    }
    const action = nextAction({
      active: { since: "", task: id },
      claimed: new Set(),
      invalid: [],
      packs,
      tasks: [pointed.task],
      uncoveredLocks: new Map(),
    });
    return actionRow(action, [pointed.task], []);
  }
  const ids = taskFilesWithin(root, projectPacks.bytes);
  if (ids === null) return null;
  const listing = listTasks(root, config, ids);
  const action = nextAction({
    active: null,
    claimed: new Set(),
    invalid: listing.invalid,
    packs,
    tasks: listing.tasks,
    uncoveredLocks: new Map(),
  });
  return actionRow(action, listing.tasks, listing.invalid);
}

function pointedTask(
  root: string,
  state: string,
  config: AriConfig,
): { task: Task; contractText: string } | null | typeof SKIPPED_POINTER {
  const pointer = join(state, ACTIVE_FILE);
  if (!existsSync(pointer)) return null;
  if (!within(pointer)) return SKIPPED_POINTER;
  const id = readActive(state)?.task ?? null;
  if (id === null) return null;
  const contract = join(root, contractFile(id));
  const record = join(root, recordFile(id));
  if (!existsSync(contract) || !existsSync(record)) return null;
  if (!within(contract) || !within(record)) return SKIPPED_POINTER;
  const stored = readTask(root, id, config);
  return OCCUPYING.has(stored.task.record.status) ? stored : null;
}

function actionRow(action: NextAction, tasks: readonly Task[], invalid: readonly InvalidTask[]): Row {
  const id = action.task ?? "";
  const task = tasks.find((candidate) => candidate.contract.id === id);
  switch (action.action) {
    case "continue":
      return suggestion("ari check", `stage ${action.stage ?? ""} of ${id}, then ari done`);
    case "wait":
      return suggestion(`ari approve ${id}`, `a person approves stage ${action.stage ?? ""} of ${id}`);
    case "resolve":
      return suggestion(answerCommand(id), `a person answers: ${task?.record.question ?? ""}`);
    case "start":
      if (task?.record.status === "ready") return suggestion(startCommand(id), `${id} is ready to start`);
      return suggestion(
        "ari next",
        `${id} is ${task?.record.status ?? ""} but held nowhere here; ari next checks the other worktrees first`,
      );
    case "fix":
      return invalid.some((item) => item.id === id)
        ? suggestion("ari task", action.instruction)
        : suggestion(`ari task ${id}`, action.instruction);
    case "ready":
      return suggestion(startCommand(id), `complete ${contractFile(id)} first`);
    case "new":
      return suggestion("ari task --new <title>", "no tasks yet: create one and write its contract");
  }
}

function reportRow(common: string): Row {
  const file = newestReportFile(join(common, STATE_DIRECTORY, RUN_DIRECTORY, REPORT_DIRECTORY));
  if (file === null) return null;
  const text = textWithin(file);
  if (text === null) return null;
  const waiting = tasksWaitingForPeople(parseReportText(text, file)).length;
  return waiting === 0 ? null : suggestion("ari run --report", `${waiting} task(s) of the last run wait for a person`);
}

function blockRow(root: string): Row {
  const text = textWithin(join(root, AGENTS_FILE));
  if (agentsBlockText(text) === text) return null;
  const present = text?.includes(BLOCK_BEGIN) === true;
  return suggestion(
    "ari install",
    present
      ? "the AGENTS.md block is outdated; a bare run refreshes it"
      : "the AGENTS.md block is missing; a bare run writes it",
  );
}

function hooksRow(root: string): Row {
  const claude = adapterNamed(CLAUDE);
  const claudeHooks = hooksInText(claude, textWithin(join(root, claude.file)));
  const found = HOOK_ADAPTERS.flatMap((adapter): HookFinding[] => {
    if (!existsSync(join(root, dirname(adapter.file)))) return [];
    const text = textWithin(join(root, adapter.file));
    if (!hooksInText(adapter, text)) {
      const covered = claudeHooks && HOOK_READERS.some((reader) => reader === adapter.name);
      return covered ? [] : [{ adapter, state: "missing" }];
    }
    return agentHooksText(adapter, text) === text ? [] : [{ adapter, state: "outdated" }];
  });
  if (found.length === 0) return null;
  const labels = (state: HookFinding["state"]): string[] =>
    found.filter((item) => item.state === state).map((item) => item.adapter.label);
  const missing = labels("missing");
  const outdated = labels("outdated");
  const parts = [
    ...(missing.length === 0 ? [] : [`missing for ${missing.join(", ")}`]),
    ...(outdated.length === 0 ? [] : [`outdated for ${outdated.join(", ")}`]),
  ];
  const names = found.map((item) => item.adapter.name).join(",");
  return suggestion(`ari install --agent ${names} --hooks`, `ari's hooks are ${parts.join(", and ")}`);
}

function trustRow(root: string, config: AriConfig, environment: NodeJS.ProcessEnv): Row {
  if (trustedByEnvironment(environment)) return null;
  const status = trustStatus(root, config);
  if (!needsTrust(status)) return null;
  const why =
    status.state === "changed"
      ? "the configured commands changed since a person trusted them"
      : "a person reviews the configured commands before ari runs them";
  return suggestion("ari approve --config", why);
}

function autoMemoryRow(root: string, mainCheckout: string, environment: NodeJS.ProcessEnv): Row {
  const claude = adapterNamed(CLAUDE);
  if (!hooksInText(claude, textWithin(join(root, claude.file)))) return null;
  const decision = autoMemoryDecision(root, mainCheckout, environment);
  if (decision.off) return null;
  if (installDecides(decision)) {
    return suggestion(AUTO_MEMORY_INSTALL_COMMAND, "Claude Code's auto memory is on beside ari's memory");
  }
  return suggestion("ari doctor", `Claude Code's auto memory is on: ${turnsOn(decision)}`);
}

function autoMemoryDecision(root: string, mainCheckout: string, environment: NodeJS.ProcessEnv): AutoMemoryDecision {
  const claude = adapterNamed(CLAUDE);
  const project = textWithin(join(root, claude.file));
  const user = userSettings(environment);
  const settings: AutoMemorySettings[] = [
    { label: LOCAL_SETTINGS, scope: "local", settings: jsonWithin(mainCheckout, LOCAL_SETTINGS) },
    {
      label: PROJECT_SETTINGS,
      scope: "project",
      settings: project === null ? null : parseJsonObject(claude.file, project),
    },
    { label: user.label, scope: "user", settings: jsonWithin(user.base, user.file) },
  ];
  return decideAutoMemory(environment[AUTO_MEMORY_VARIABLE], settings);
}

function turnsOn(decision: AutoMemoryDecision): string {
  switch (decision.by) {
    case "variable":
      return `${AUTO_MEMORY_VARIABLE}=${decision.value} turns it on`;
    case "settings":
      return `${decision.label} sets ${AUTO_MEMORY_KEY} to ${JSON.stringify(decision.value)}`;
    case "nothing":
      return "nothing turns it off";
  }
}

function readConfigWithin(root: string): AriConfig {
  const path = join(root, CONFIG_PATH);
  if (existsSync(path) && !within(path)) throw new OverCap();
  return broken(CONFIG_PATH, () => readConfig(root));
}

function readPacksWithin(root: string): ProjectPacks {
  const names = projectPackNames(root);
  if (names.length > SUGGEST_MAX_TASKS) throw new OverCap();
  const sizes = names.map((name) => statSync(join(root, packFile(name))).size);
  const bytes = sizes.reduce((total, size) => total + size, 0);
  if (bytes > SUGGEST_MAX_BYTES || sizes.some((size) => size > SUGGEST_MAX_FILE_BYTES)) throw new OverCap();
  return { bytes, packs: names.map((name) => broken(packFile(name), () => readProjectPack(root, name))) };
}

function broken<T>(file: string, read: () => T): T {
  try {
    return read();
  } catch (error) {
    if (!(error instanceof Exit)) throw error;
    throw new Broken(`${file} cannot be read: ${error.message}`);
  }
}

function taskFilesWithin(root: string, packBytes: number): string[] | null {
  const directory = join(root, ARI_DIRECTORY, TASKS_DIRECTORY);
  const names = existsSync(directory) ? readdirSync(directory) : [];
  const contracts = names.filter((name) => name.endsWith(CONTRACT_EXTENSION));
  if (contracts.length > SUGGEST_MAX_TASKS) return null;
  const files = names.filter((name) => name.endsWith(CONTRACT_EXTENSION) || name.endsWith(RECORD_EXTENSION));
  const sizes = files.map((name) => statSync(join(directory, name)).size);
  const bytes = sizes.reduce((total, size) => total + size, packBytes);
  if (bytes > SUGGEST_MAX_BYTES || sizes.some((size) => size > SUGGEST_MAX_FILE_BYTES)) return null;
  return contracts
    .map((name) => basename(name, CONTRACT_EXTENSION))
    .filter(isTaskId)
    .sort(compareStrings);
}

function gitLocations(root: string): Locations {
  const entry = join(root, GIT_ENTRY);
  if (statSync(entry).isDirectory()) return { common: entry, mainCheckout: root, state: join(entry, STATE_DIRECTORY) };
  const pointer = (textWithin(entry) ?? "").trim();
  if (!pointer.startsWith(GIT_FILE_PREFIX)) throw new Error(`${entry} does not name a git directory`);
  const gitDirectory = resolve(root, pointer.slice(GIT_FILE_PREFIX.length).trim());
  const common = textWithin(join(gitDirectory, COMMON_DIRECTORY_FILE));
  const commonDirectory = common === null ? gitDirectory : resolve(gitDirectory, common.trim());
  const mainCheckout = basename(commonDirectory) === GIT_ENTRY ? dirname(commonDirectory) : root;
  return { common: commonDirectory, mainCheckout, state: join(gitDirectory, STATE_DIRECTORY) };
}

function repositoryRoot(directory: string): string | null {
  if (existsSync(join(directory, GIT_ENTRY))) return directory;
  const parent = dirname(directory);
  return parent === directory ? null : repositoryRoot(parent);
}

function adapterNamed(name: string): HookAdapter {
  const adapter = HOOK_ADAPTERS.find((candidate) => candidate.name === name);
  if (adapter === undefined) throw new Error(`ari has no hook adapter named ${name}`);
  return adapter;
}

function jsonWithin(base: string, file: string): JsonObject | null {
  const text = textWithin(join(base, file));
  return text === null ? null : parseJsonObject(file, text);
}

function textWithin(path: string): string | null {
  if (!existsSync(path)) return null;
  if (!within(path)) throw new OverCap();
  return readFileSync(path, "utf8");
}

function within(path: string): boolean {
  const stats = statSync(path);
  return stats.isFile() && stats.size <= SUGGEST_MAX_FILE_BYTES;
}

class OverCap extends Error {}

class Broken extends Error {}

function load<T>(read: () => T): Loaded<T> {
  try {
    return { kind: "ok", value: read() };
  } catch (error) {
    return error instanceof Broken ? { kind: "broken", reason: error.message } : SKIPPED;
  }
}

function attempt<T>(read: () => T | null): T | null {
  try {
    return read();
  } catch {
    return null;
  }
}

function suggestion(command: string, reason: string): Suggestion {
  const fitted = reason.length <= SUGGEST_MAX_REASON ? reason : `${reason.slice(0, SUGGEST_MAX_REASON - 1)}${ELLIPSIS}`;
  return { command, reason: fitted };
}
