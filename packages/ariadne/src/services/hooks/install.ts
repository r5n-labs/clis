import { Exit } from "@r5n/cli-core";
import { type InstallAction, isJsonObject, type JsonObject, readJsonObject, writeJsonObject } from "./settings-file";
import type { HookAdapter, HookEvent, HookRegistration } from "./types";

export type InstalledHooks = { agent: string; file: string; action: InstallAction; events: HookEvent[] };

const HOOK_COMMAND = "ari hook";
const HOOKS_KEY = "hooks";
const VERSION_KEY = "version";
const FLAT_FORMAT_VERSION = 1;
const HANDLER_COMMAND_KEYS = ["command", "bash", "powershell"];

function hookCommand(agent: string, event: HookEvent): string {
  return `${HOOK_COMMAND} ${agent} ${event}`;
}

export function installAgentHooks(root: string, adapter: HookAdapter): InstalledHooks {
  const settings = readJsonObject(root, adapter.file) ?? {};
  const merged = mergeHooks(settings, adapter);
  const action = writeJsonObject(root, adapter.file, merged);
  return { action, agent: adapter.name, events: implementedEvents(adapter), file: adapter.file };
}

export function agentHooksInstalled(root: string, adapter: HookAdapter): boolean {
  const settings = readJsonObject(root, adapter.file);
  if (settings === null) return false;
  const hooks = settings[HOOKS_KEY];
  if (!isJsonObject(hooks)) return false;
  return Object.values(hooks).some(
    (entries) => Array.isArray(entries) && entries.some((entry) => containsManagedHandler(entry, adapter)),
  );
}

export function implementedEvents(adapter: HookAdapter): HookEvent[] {
  return [...new Set(adapter.registrations.map((entry) => entry.event))];
}

function mergeHooks(settings: JsonObject, adapter: HookAdapter): JsonObject {
  const existing = settings[HOOKS_KEY] ?? {};
  if (!isJsonObject(existing)) {
    throw new Exit(`${adapter.file} has a "${HOOKS_KEY}" value that is not an object`, `Fix ${adapter.file}`);
  }
  const hooks: JsonObject = {};
  for (const [event, entries] of Object.entries(existing)) {
    if (!Array.isArray(entries)) {
      throw new Exit(`${adapter.file} has hooks.${event} that is not a list`, `Fix ${adapter.file}`);
    }
    const merged = mergeEvent(entries, adapter, registrationsFor(adapter, event));
    if (merged.length > 0 || entries.length === 0) hooks[event] = merged;
  }
  for (const entry of adapter.registrations) {
    if (!Object.hasOwn(hooks, entry.agentEvent)) {
      hooks[entry.agentEvent] = mergeEvent([], adapter, registrationsFor(adapter, entry.agentEvent));
    }
  }
  const versioned = adapter.layout === "flat" ? { [VERSION_KEY]: settings[VERSION_KEY] ?? FLAT_FORMAT_VERSION } : {};
  return { ...settings, ...versioned, [HOOKS_KEY]: hooks };
}

function registrationsFor(adapter: HookAdapter, agentEvent: string): HookRegistration[] {
  return adapter.registrations.filter((entry) => entry.agentEvent === agentEvent);
}

function mergeEvent(
  entries: readonly unknown[],
  adapter: HookAdapter,
  registrations: readonly HookRegistration[],
): unknown[] {
  const pending = new Set(registrations);
  const merged = entries.flatMap((entry) => {
    if (!containsManagedHandler(entry, adapter)) return [entry];
    const commands = managedCommands(entry, adapter);
    const replaced = [...pending].filter((registration) =>
      commands.includes(hookCommand(adapter.name, registration.event)),
    );
    for (const registration of replaced) pending.delete(registration);
    return [
      ...withoutManaged([entry], adapter),
      ...replaced.map((registration) => managedEntry(adapter, registration)),
    ];
  });
  return [...merged, ...[...pending].map((registration) => managedEntry(adapter, registration))];
}

function managedCommands(entry: unknown, adapter: HookAdapter): string[] {
  const grouped = isJsonObject(entry) && Array.isArray(entry.hooks) ? entry.hooks : [];
  const handlers: unknown[] = adapter.layout === "flat" ? [entry] : grouped;
  return handlers.filter((handler) => isManagedHandler(handler, adapter)).flatMap(handlerCommands);
}

function handlerCommands(handler: unknown): string[] {
  if (!isJsonObject(handler)) return [];
  return HANDLER_COMMAND_KEYS.map((key) => handler[key]).filter((value): value is string => typeof value === "string");
}

function managedEntry(adapter: HookAdapter, entry: HookRegistration): JsonObject {
  const handler = adapter.handler(hookCommand(adapter.name, entry.event), entry);
  if (adapter.layout === "flat") return handler;
  return entry.matcher === null ? { hooks: [handler] } : { hooks: [handler], matcher: entry.matcher };
}

function withoutManaged(entries: readonly unknown[], adapter: HookAdapter): unknown[] {
  return entries.flatMap((entry) => {
    if (adapter.layout === "flat") return isManagedHandler(entry, adapter) ? [] : [entry];
    if (!isJsonObject(entry) || !Array.isArray(entry.hooks)) return [entry];
    const handlers = entry.hooks.filter((handler) => !isManagedHandler(handler, adapter));
    if (handlers.length === entry.hooks.length) return [entry];
    return handlers.length === 0 ? [] : [{ ...entry, hooks: handlers }];
  });
}

function containsManagedHandler(entry: unknown, adapter: HookAdapter): boolean {
  if (adapter.layout === "flat") return isManagedHandler(entry, adapter);
  return isJsonObject(entry) && Array.isArray(entry.hooks) && entry.hooks.some((h) => isManagedHandler(h, adapter));
}

function isManagedHandler(handler: unknown, adapter: HookAdapter): boolean {
  if (!isJsonObject(handler)) return false;
  const prefix = `${HOOK_COMMAND} ${adapter.name} `;
  return HANDLER_COMMAND_KEYS.some((key) => {
    const value = handler[key];
    return typeof value === "string" && value.startsWith(prefix);
  });
}
