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

const HOOK_COMMAND = "ari hook";
const FLAT_FORMAT_VERSION = 1;
const RECEIPTS_STORE = "hooks.json";

function hookCommand(agent: string, event: string): string {
  return `${HOOK_COMMAND} ${agent} ${event}`;
}

export function agentHooksFile(root: string, adapter: HookAdapter, state: string): ManagedFile {
  const { file } = adapter;
  return {
    base: root,
    file,
    install: (text) => planHookFile(adapter, text).next,
    managed: (text) => managedHooks(adapter, text),
    receipts: { directory: state, store: RECEIPTS_STORE },
    remove: (text) => {
      const settings = withRegistrations(parseJsonObject(file, text), adapter, []);
      return jsonObjectText(text, withoutRecordedKeys(settings, recordedKeys(state, file)));
    },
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
  const settings = before === null ? {} : parseJsonObject(adapter.file, before);
  return jsonObjectText(before, withRegistrations(settings, adapter, adapter.registrations));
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
  if (text === null) return false;
  const { hooks } = parseJsonObject(adapter.file, text);
  if (!isJsonObject(hooks)) return false;
  return Object.values(hooks)
    .flat()
    .some((entry) => entryCommands(entry, adapter).length > 0);
}

function withRegistrations(
  { hooks: existing = {}, ...settings }: JsonObject,
  adapter: HookAdapter,
  registrations: readonly HookRegistration[],
): JsonObject {
  if (!isJsonObject(existing)) throw malformed(adapter, '"hooks" value that is not an object');
  const events = new Set([...Object.keys(existing), ...registrations.map(({ agentEvent }) => agentEvent)]);
  const merged = [...events].flatMap((event) => {
    const entries = existing[event] ?? [];
    if (!Array.isArray(entries)) throw malformed(adapter, `hooks.${event} that is not a list`);
    const next = mergeEvent(
      entries,
      adapter,
      registrations.filter(({ agentEvent }) => agentEvent === event),
    );
    return next.length === 0 && entries.length > 0 ? [] : [[event, next] as const];
  });
  const version = adapter.layout === "flat" ? { version: settings.version ?? FLAT_FORMAT_VERSION } : {};
  return { ...settings, ...version, ...(merged.length === 0 ? {} : { hooks: Object.fromEntries(merged) }) };
}

function malformed({ file }: HookAdapter, problem: string): Exit {
  return new Exit(`${file} has a ${problem}`, `Fix ${file}`);
}

function mergeEvent(
  entries: readonly unknown[],
  adapter: HookAdapter,
  registrations: readonly HookRegistration[],
): unknown[] {
  const pending = new Set(registrations);
  const merged = entries.flatMap((entry) => {
    const commands = entryCommands(entry, adapter);
    const replaced = [...pending].filter(({ event }) => commands.includes(hookCommand(adapter.name, event)));
    for (const registration of replaced) pending.delete(registration);
    return [...withoutManaged(entry, adapter), ...replaced.map((registration) => managedEntry(adapter, registration))];
  });
  return [...merged, ...[...pending].map((registration) => managedEntry(adapter, registration))];
}

function managedEntry(adapter: HookAdapter, entry: HookRegistration): JsonObject {
  const handler = adapter.handler(hookCommand(adapter.name, entry.event), entry);
  if (adapter.layout === "flat") return handler;
  return entry.matcher === null ? { hooks: [handler] } : { hooks: [handler], matcher: entry.matcher };
}

function withoutManaged(entry: unknown, adapter: HookAdapter): unknown[] {
  const handlers = handlersOf(entry, adapter);
  const kept = handlers.filter((handler) => managedCommands(handler, adapter).length === 0);
  if (kept.length === handlers.length) return [entry];
  return kept.length > 0 && isJsonObject(entry) ? [{ ...entry, hooks: kept }] : [];
}

function entryCommands(entry: unknown, adapter: HookAdapter): string[] {
  return handlersOf(entry, adapter).flatMap((handler) => managedCommands(handler, adapter));
}

function handlersOf(entry: unknown, { layout }: HookAdapter): unknown[] {
  if (layout === "flat") return [entry];
  return isJsonObject(entry) && Array.isArray(entry.hooks) ? entry.hooks : [];
}

function managedCommands(handler: unknown, { name }: HookAdapter): string[] {
  const values = isJsonObject(handler) ? Object.values(handler) : [];
  const prefix = hookCommand(name, "");
  return values.filter((value): value is string => typeof value === "string" && value.startsWith(prefix));
}
