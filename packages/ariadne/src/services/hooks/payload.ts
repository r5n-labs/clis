import type { HookEvent, HookInput, HookPayload } from "./types";

const PATCH_PATH_PREFIXES = ["*** Add File: ", "*** Update File: ", "*** Delete File: ", "*** Move to: "];

export function stringField(record: unknown, key: string): string | null {
  if (typeof record !== "object" || record === null) return null;
  const value = (record as Record<string, unknown>)[key];
  return typeof value === "string" ? value : null;
}

export function objectField(record: unknown, key: string): Record<string, unknown> | null {
  if (typeof record !== "object" || record === null) return null;
  const value = (record as Record<string, unknown>)[key];
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function firstString(record: unknown, key: string): string | null {
  if (typeof record !== "object" || record === null) return null;
  const value = (record as Record<string, unknown>)[key];
  return Array.isArray(value) && typeof value[0] === "string" ? value[0] : null;
}

export function payloadCwd(payload: HookPayload, fallbackCwd: string): string {
  return stringField(payload, "cwd") ?? fallbackCwd;
}

export function patchPaths(patch: string): string[] {
  return patch.split(/\r?\n/).flatMap((line) => {
    const prefix = PATCH_PATH_PREFIXES.find((candidate) => line.startsWith(candidate));
    const path = prefix === undefined ? "" : line.slice(prefix.length).trim();
    return path.length > 0 ? [path] : [];
  });
}

export function hookInput(event: HookEvent, cwd: string, fields: Partial<Omit<HookInput, "event" | "cwd">>): HookInput {
  return { command: fields.command ?? null, cwd, event, paths: fields.paths ?? [], tool: fields.tool ?? null };
}

export function json(value: unknown): string {
  return JSON.stringify(value);
}
