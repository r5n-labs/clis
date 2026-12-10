import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { compareStrings } from "../../domain/compare";
import { sha256Hex } from "../../domain/hash";
import { type PrivacyFlag, scanPrivacy } from "../../domain/privacy";
import type { KnowledgeKind } from "../../domain/types";

export type MemoryFrontMatter = {
  name: string | null;
  description: string | null;
  type: string | null;
  modified: string | null;
};
export type Suggested = { kind: KnowledgeKind; local: boolean };
export type ScannedFile = {
  name: string;
  sha256: string | null;
  bytes: number;
  skipped: string | null;
  index: boolean;
  links: string[];
  frontMatter: MemoryFrontMatter | null;
  body: string | null;
  suggested: Suggested;
  privacy: PrivacyFlag[];
};

export const IMPORT_MAX_FILES = 100;
export const IMPORT_MAX_FILE_BYTES = 262_144;
export const IMPORT_MAX_BYTES = 2_097_152;
export const INDEX_FILE = "MEMORY.md";

const MARKDOWN_EXTENSION = ".md";
const FRONT_MATTER_FENCE = "---";
const FRONT_MATTER_MAX_LINES = 50;
const FRONT_MATTER_KEYS = ["name", "description", "type", "modified"] as const;
const KEY_VALUE = /^([A-Za-z_][A-Za-z0-9_-]*)\s*:\s*(.*)$/;
const QUOTED = /^(["'])(.*)\1$/;
const MARKDOWN_LINK = /\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g;
const LINK_PREFIX = "./";
const ANCHOR = /[#?].*$/;
const LINE_BREAK = /\r?\n/;
const PERSONAL_TYPES: ReadonlySet<string> = new Set(["user", "feedback"]);

export function memoryFileNames(directory: string): string[] {
  return readdirSync(directory)
    .filter((name) => name.endsWith(MARKDOWN_EXTENSION))
    .filter((name) => {
      try {
        return lstatSync(join(directory, name)).isFile();
      } catch {
        return false;
      }
    })
    .sort(compareStrings);
}

export function scanMemoryDirectory(directory: string): ScannedFile[] {
  const names = memoryFileNames(directory);
  let total = 0;
  let read = 0;
  return names.map((name) => {
    const bytes = lstatSync(join(directory, name)).size;
    const reason = skipReason(read, bytes, total);
    if (reason !== null) return skippedFile(name, bytes, reason);
    total += bytes;
    read += 1;
    const raw = readFileSync(join(directory, name));
    return readFile(name, raw, names);
  });
}

function skipReason(read: number, bytes: number, total: number): string | null {
  if (read >= IMPORT_MAX_FILES) return `ari reads at most ${IMPORT_MAX_FILES} files`;
  if (bytes > IMPORT_MAX_FILE_BYTES) return `the file is over ${IMPORT_MAX_FILE_BYTES} bytes`;
  if (total + bytes > IMPORT_MAX_BYTES) return `ari reads at most ${IMPORT_MAX_BYTES} bytes in all`;
  return null;
}

function skippedFile(name: string, bytes: number, reason: string): ScannedFile {
  return {
    body: null,
    bytes,
    frontMatter: null,
    index: name === INDEX_FILE,
    links: [],
    name,
    privacy: [],
    sha256: null,
    skipped: reason,
    suggested: { kind: "fact", local: false },
  };
}

function readFile(name: string, raw: Buffer, names: readonly string[]): ScannedFile {
  const text = raw.toString("utf8");
  const { body, frontMatter } = splitLenient(text);
  const index = name === INDEX_FILE;
  const privacy = scanPrivacy(text);
  return {
    body,
    bytes: raw.length,
    frontMatter,
    index,
    links: index ? linkedFiles(text, names, name) : [],
    name,
    privacy,
    sha256: sha256Hex(raw),
    skipped: null,
    suggested: suggestion(index ? null : (frontMatter?.type ?? null), privacy.length > 0),
  };
}

export function splitLenient(text: string): { frontMatter: MemoryFrontMatter | null; body: string } {
  const lines = text.split(LINE_BREAK);
  if (lines[0]?.trim() !== FRONT_MATTER_FENCE) return { body: text, frontMatter: null };
  const close = lines.findIndex((line, index) => index > 0 && line.trim() === FRONT_MATTER_FENCE);
  if (close < 0 || close >= FRONT_MATTER_MAX_LINES) return { body: text, frontMatter: null };
  const frontMatter: MemoryFrontMatter = { description: null, modified: null, name: null, type: null };
  for (const line of lines.slice(1, close)) {
    const match = KEY_VALUE.exec(line);
    const key = FRONT_MATTER_KEYS.find((known) => known === match?.[1]);
    if (key === undefined || match === null) continue;
    const value = (match[2] ?? "").trim();
    frontMatter[key] = QUOTED.exec(value)?.[2] ?? value;
  }
  return { body: lines.slice(close + 1).join("\n"), frontMatter };
}

function linkedFiles(text: string, names: readonly string[], self: string): string[] {
  const linked = new Set<string>();
  for (const match of text.matchAll(MARKDOWN_LINK)) {
    const target = decoded((match[1] ?? "").replace(ANCHOR, ""));
    const name = target.startsWith(LINK_PREFIX) ? target.slice(LINK_PREFIX.length) : target;
    if (name !== self && names.includes(name)) linked.add(name);
  }
  return [...linked].sort(compareStrings);
}

function decoded(target: string): string {
  try {
    return decodeURIComponent(target);
  } catch {
    return target;
  }
}

function suggestion(type: string | null, flagged: boolean): Suggested {
  if (type !== null && PERSONAL_TYPES.has(type)) return { kind: "constraint", local: true };
  return { kind: "fact", local: flagged };
}

export function isPersonalType(file: ScannedFile): boolean {
  return file.frontMatter?.type === "user";
}
