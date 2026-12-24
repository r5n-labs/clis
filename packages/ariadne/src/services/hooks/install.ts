import { Exit } from "@r5n/cli-core";
import { diskView, type FileView } from "../integrations/file-view";
import { installManagedFile, type ManagedFile, removeManagedFile } from "../integrations/managed-file";
import type { Removed } from "../integrations/removal";
import {
  type InstallAction,
  isJsonObject,
  type JsonObject,
  jsonObjectText,
  parseJsonObject,
  plannedAction,
  settingsText,
} from "./settings-file";
import {
  forgetKeys,
  type KeyChange,
  missingKeys,
  plannedKeys,
  recordedKeys,
  recordKeys,
  withoutRecordedKeys,
} from "./settings-keys";
import type { HookAdapter, HookEvent, HookRegistration } from "./types";

export type UninstalledHooks = { agent: string; file: string; action: InstallAction };
export type InstalledHooks = {
  agent: string;
  file: string;
  action: InstallAction;
  events: HookEvent[];
  settings: KeyChange[];
};
export type HookFilePlan = { next: string; hooks: InstallAction; settings: KeyChange[]; added: JsonObject };
export type RemovedHooks = { hooks: Removed; keys: InstallAction };
export type HookSet = {
  file: string;
  layout: HookAdapter["layout"];
  registrations: readonly HookRegistration[];
  command(event: HookEvent): string;
  owns(value: string): boolean;
  entry(registration: HookRegistration): JsonObject;
};

const HOOK_COMMAND = "ari hook";
const FLAT_FORMAT_VERSION = 1;
const RECEIPTS_STORE = "hooks.json";

function hookCommand(agent: string, event: string): string {
  return `${HOOK_COMMAND} ${agent} ${event}`;
}

function projectSet(adapter: HookAdapter): HookSet {
  const prefix = hookCommand(adapter.name, "");
  return {
    command: (event) => hookCommand(adapter.name, event),
    entry: (registration) => adapter.handler(hookCommand(adapter.name, registration.event), registration),
    file: adapter.file,
    layout: adapter.layout,
    owns: (value) => value.startsWith(prefix),
    registrations: adapter.registrations,
  };
}

export function hookSetText(set: HookSet, before: string | null): string {
  const settings = before === null ? {} : parseJsonObject(set.file, before);
  return jsonObjectText(before, withRegistrations(settings, set, set.registrations));
}

export function hookSetInText(set: HookSet, text: string | null): boolean {
  if (text === null) return false;
  const { hooks } = parseJsonObject(set.file, text);
  if (!isJsonObject(hooks)) return false;
  return Object.values(hooks)
    .flat()
    .some((entry) => entryCommands(entry, set).length > 0);
}

export function withoutHookSet(set: HookSet, text: string): JsonObject {
  return withRegistrations(parseJsonObject(set.file, text), set, []);
}

export function agentHooksFile(root: string, adapter: HookAdapter, state: string): ManagedFile {
  const { file } = adapter;
  return {
    base: root,
    file,
    install: (text) => planHookFile(adapter, text).next,
    managed: (text) => managedHooks(adapter, text),
    receipts: { directory: state, store: RECEIPTS_STORE },
    remove: (text) =>
      jsonObjectText(text, withoutRecordedKeys(withoutHookSet(projectSet(adapter), text), recordedKeys(state, file))),
  };
}

export function installAgentHooks(root: string, adapter: HookAdapter, state: string): InstalledHooks {
  const plan = planHookFile(adapter, settingsText(root, adapter.file));
  installManagedFile(agentHooksFile(root, adapter, state));
  recordKeys(state, adapter.file, plan.added);
  return {
    action: plan.hooks,
    agent: adapter.name,
    events: implementedEvents(adapter),
    file: adapter.file,
    settings: plan.settings,
  };
}

export function planHookFile(adapter: HookAdapter, before: string | null): HookFilePlan {
  const hooksText = agentHooksText(adapter, before);
  const hooks = plannedAction(before, hooksText);
  const defaults = adapter.defaults ?? {};
  if (Object.keys(defaults).length === 0) return { added: {}, hooks, next: hooksText, settings: [] };
  const settings = parseJsonObject(adapter.file, hooksText);
  const added = missingKeys(defaults, settings);
  const next = Object.keys(added).length === 0 ? hooksText : jsonObjectText(hooksText, { ...settings, ...added });
  return { added, hooks, next, settings: plannedKeys(defaults, before, settings) };
}

export function agentHooksText(adapter: HookAdapter, before: string | null): string {
  return hookSetText(projectSet(adapter), before);
}

export function uninstallAgentHooks(root: string, adapter: HookAdapter, state: string): UninstalledHooks {
  const { hooks, keys } = removeAgentHooks(root, adapter, state, diskView, true);
  return { action: hooks.action === "unchanged" ? keys : hooks.action, agent: adapter.name, file: adapter.file };
}

export function removeAgentHooks(
  root: string,
  adapter: HookAdapter,
  state: string,
  view: FileView,
  forget: boolean,
): RemovedHooks {
  const hooks = removeManagedFile(agentHooksFile(root, adapter, state), view, forget);
  const keys = removeRecordedKeys(root, adapter.file, state, view);
  if (forget) forgetKeys(state, adapter.file);
  return { hooks, keys };
}

function removeRecordedKeys(root: string, file: string, state: string, view: FileView): InstallAction {
  const text = view.read(root, file);
  const recorded = recordedKeys(state, file);
  if (text === null || Object.keys(recorded).length === 0) return "unchanged";
  const next = jsonObjectText(text, withoutRecordedKeys(parseJsonObject(file, text), recorded));
  const action = plannedAction(text, next);
  if (action !== "unchanged") view.write(root, file, next);
  return action;
}

export function settingsPending(adapter: HookAdapter, text: string | null): boolean {
  const defaults = adapter.defaults ?? {};
  if (Object.keys(defaults).length === 0) return false;
  const settings = text === null ? {} : parseJsonObject(adapter.file, text);
  return Object.keys(missingKeys(defaults, settings)).length > 0;
}

export function agentHooksInstalled(root: string, adapter: HookAdapter): boolean {
  return managedHooks(adapter, settingsText(root, adapter.file));
}

export function hooksInText(adapter: HookAdapter, text: string | null): boolean {
  return managedHooks(adapter, text);
}

export function implementedEvents(adapter: HookAdapter): HookEvent[] {
  return [...new Set(adapter.registrations.map((entry) => entry.event))];
}

function managedHooks(adapter: HookAdapter, text: string | null): boolean {
  return hookSetInText(projectSet(adapter), text);
}

function withRegistrations(
  { hooks: existing = {}, ...settings }: JsonObject,
  set: HookSet,
  registrations: readonly HookRegistration[],
): JsonObject {
  if (!isJsonObject(existing)) throw malformed(set, '"hooks" value that is not an object');
  const events = new Set([...Object.keys(existing), ...registrations.map(({ agentEvent }) => agentEvent)]);
  const merged = [...events].flatMap((event) => {
    const entries = existing[event] ?? [];
    if (!Array.isArray(entries)) throw malformed(set, `hooks.${event} that is not a list`);
    const next = mergeEvent(
      entries,
      set,
      registrations.filter(({ agentEvent }) => agentEvent === event),
    );
    return next.length === 0 && entries.length > 0 ? [] : [[event, next] as const];
  });
  const version = set.layout === "flat" ? { version: settings.version ?? FLAT_FORMAT_VERSION } : {};
  return { ...settings, ...version, ...(merged.length === 0 ? {} : { hooks: Object.fromEntries(merged) }) };
}

function malformed({ file }: HookSet, problem: string): Exit {
  return new Exit(`${file} has a ${problem}`, `Fix ${file}`);
}

function mergeEvent(entries: readonly unknown[], set: HookSet, registrations: readonly HookRegistration[]): unknown[] {
  const pending = new Set(registrations);
  const merged = entries.flatMap((entry) => {
    const commands = entryCommands(entry, set);
    const replaced = [...pending].filter(({ event }) => commands.includes(set.command(event)));
    for (const registration of replaced) pending.delete(registration);
    return [...withoutManaged(entry, set), ...replaced.map((registration) => managedEntry(set, registration))];
  });
  return [...merged, ...[...pending].map((registration) => managedEntry(set, registration))];
}

function managedEntry(set: HookSet, entry: HookRegistration): JsonObject {
  const handler = set.entry(entry);
  if (set.layout === "flat") return handler;
  return entry.matcher === null ? { hooks: [handler] } : { hooks: [handler], matcher: entry.matcher };
}

function withoutManaged(entry: unknown, set: HookSet): unknown[] {
  const handlers = handlersOf(entry, set);
  const kept = handlers.filter((handler) => managedCommands(handler, set).length === 0);
  if (kept.length === handlers.length) return [entry];
  return kept.length > 0 && isJsonObject(entry) ? [{ ...entry, hooks: kept }] : [];
}

function entryCommands(entry: unknown, set: HookSet): string[] {
  return handlersOf(entry, set).flatMap((handler) => managedCommands(handler, set));
}

function handlersOf(entry: unknown, { layout }: HookSet): unknown[] {
  if (layout === "flat") return [entry];
  return isJsonObject(entry) && Array.isArray(entry.hooks) ? entry.hooks : [];
}

function managedCommands(handler: unknown, set: HookSet): string[] {
  const values = isJsonObject(handler) ? Object.values(handler) : [];
  return values.filter((value): value is string => typeof value === "string" && set.owns(value));
}
