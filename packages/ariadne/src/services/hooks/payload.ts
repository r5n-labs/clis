import type { HookEvent, HookInput, HookPayload } from "./types";

const PATCH_PATH = /^\*\*\* (?:(?:Add|Update|Delete) File|Move to): (.+)/;
const LINE_BREAK = /\r?\n/;

export function fieldOf(record: unknown, key: string): unknown {
  return typeof record === "object" && record !== null ? (record as Record<string, unknown>)[key] : undefined;
}

export function stringField(record: unknown, key: string): string | null {
  const value = fieldOf(record, key);
  return typeof value === "string" ? value : null;
}

export function payloadCwd(payload: HookPayload, fallbackCwd: string): string {
  return stringField(payload, "cwd") ?? fallbackCwd;
}

export function patchPaths(patch: string): string[] {
  return patch.split(LINE_BREAK).flatMap((line) => PATCH_PATH.exec(line.trim())?.[1]?.trim() ?? []);
}

export function hookInput(event: HookEvent, cwd: string, fields: Partial<Omit<HookInput, "event" | "cwd">>): HookInput {
  return { command: fields.command ?? null, cwd, event, paths: fields.paths ?? [], tool: fields.tool ?? null };
}
