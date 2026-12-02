import { Exit } from "@r5n/cli-core";
import { diskView, type FileView } from "../integrations/file-view";
import { carryOut, DELETE_FILE, NO_REMOVAL, type Removal, type Removed, rewriteTo } from "../integrations/removal";
import { type InstallReceipt, readReceipt, writeReceipt } from "./install-receipt";
import {
  type InstallAction,
  isJsonObject,
  type JsonObject,
  jsonObjectText,
  parseJsonObject,
  readJsonObject,
  settingsText,
  writeSettings,
} from "./settings-file";
import type { HookAdapter, HookEvent, HookRegistration } from "./types";

export type UninstalledHooks = { agent: string; file: string; action: InstallAction };
export type InstalledHooks = { agent: string; file: string; action: InstallAction; events: HookEvent[] };

const HOOK_COMMAND = "ari hook";
const FLAT_FORMAT_VERSION = 1;

function hookCommand(agent: string, event: string): string {
  return `${HOOK_COMMAND} ${agent} ${event}`;
}

export function installAgentHooks(root: string, adapter: HookAdapter, state: string): InstalledHooks {
  const { file, name } = adapter;
  const before = settingsText(root, file);
  const settings = before === null ? {} : parseJsonObject(file, before);
  const receipt = readReceipt(state, file);
  const fresh = hasManagedHooks(settings, adapter) ? undefined : before;
  const original = receipt?.installed === before ? receipt?.original : fresh;
  const action = writeSettings(root, file, agentHooksText(adapter, before));
  const installed = settingsText(root, file) ?? "";
  writeReceipt(state, file, original === undefined ? null : { installed, original });
  return { action, agent: name, events: implementedEvents(adapter), file };
}

export function agentHooksText(adapter: HookAdapter, before: string | null): string {
  const settings = before === null ? {} : parseJsonObject(adapter.file, before);
  return jsonObjectText(before, withRegistrations(settings, adapter, adapter.registrations));
}

export function uninstallAgentHooks(root: string, adapter: HookAdapter, state: string): UninstalledHooks {
  const { action } = removeAgentHooks(root, adapter, { forget: true, state, view: diskView });
  return { action, agent: adapter.name, file: adapter.file };
}

export function agentHooksRemoval(
  adapter: HookAdapter,
  before: string | null,
  receipt: InstallReceipt | null,
): Removal {
  if (before === null) return NO_REMOVAL;
  const settings = parseJsonObject(adapter.file, before);
  if (!hasManagedHooks(settings, adapter)) return NO_REMOVAL;
  if (receipt?.installed !== before) {
    return rewriteTo(jsonObjectText(before, withRegistrations(settings, adapter, [])), false);
  }
  return receipt.original === null ? DELETE_FILE : rewriteTo(receipt.original, true);
}

export function removeAgentHooks(
  root: string,
  adapter: HookAdapter,
  options: { state: string; view: FileView; forget: boolean },
): Removed {
  const { file } = adapter;
  const { forget, state, view } = options;
  const receipt = readReceipt(state, file);
  const removed = carryOut(root, file, agentHooksRemoval(adapter, view.read(root, file), receipt), view);
  if (forget) writeReceipt(state, file, null);
  return removed;
}

export function agentHooksInstalled(root: string, adapter: HookAdapter): boolean {
  const settings = readJsonObject(root, adapter.file);
  return settings !== null && hasManagedHooks(settings, adapter);
}

export function implementedEvents(adapter: HookAdapter): HookEvent[] {
  return [...new Set(adapter.registrations.map((entry) => entry.event))];
}

function hasManagedHooks({ hooks }: JsonObject, adapter: HookAdapter): boolean {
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
