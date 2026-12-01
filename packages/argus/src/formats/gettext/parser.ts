import type { Exit } from "@r5n/cli-core";
import { po } from "gettext-parser";
import type { SourceTarget } from "../../domain/source-target";
import { syntaxNotUnderstood } from "../../syntax/syntax-error";
import { entryRanges, type SourceRange } from "./source-ranges";

const SEMANTIC_HEADERS = ["Language", "Plural-Forms"];
const FIRST_LINE = 1;

export function translationTargets(path: string, source: string): SourceTarget[] {
  const ranges = [...entryRanges(path, source)];
  const catalogue = validatedCatalogue(path, source, ranges);
  const headers: Partial<Record<string, string>> = catalogue.headers ?? {};
  const metadata = SEMANTIC_HEADERS.flatMap((name) => {
    const value = headers[name];
    return value === undefined ? [] : [`${name}: ${value}\n`];
  }).join("");
  const targets: SourceTarget[] = [];
  for (const range of ranges) {
    const translations = rangeEntries(path, range).filter((entry) => entry.msgid !== "");
    if (!translations.length) continue;
    if (translations.length !== 1) throw syntaxNotUnderstood("Cannot locate gettext entry", path, { line: range.line });
    const entry = translations[0];
    if (!entry) continue;
    const name = `${entry.msgctxt ?? ""}:${entry.msgid}`;
    targets.push({
      id: `translations:${JSON.stringify([path, entry.msgctxt ?? "", entry.msgid])}`,
      group: "translations",
      path,
      owner: path,
      name,
      line: range.line,
      endLine: range.endLine,
      source: [metadata, range.source.trim()].filter(Boolean).join("\n"),
      comments: "",
      declarations: [],
      references: [],
      calls: [],
      translation: { id: entry.msgid, context: entry.msgctxt ?? "" },
    });
  }
  return targets;
}

function rangeEntries(path: string, range: SourceRange) {
  return Object.values(parseCatalogue(path, range.source, false, range.line).translations).flatMap(Object.values);
}

function validatedCatalogue(path: string, source: string, ranges: readonly SourceRange[]) {
  try {
    return po.parse(source, { validation: true });
  } catch (error) {
    throw invalidCatalogue(path, error, lineNumber(error) ?? failingLine(path, ranges) ?? FIRST_LINE);
  }
}

function failingLine(path: string, ranges: readonly SourceRange[]): number | undefined {
  const header = ranges.find((range) => rangeEntries(path, range).some((entry) => entry.msgid === ""));
  const seen = new Set<string>();
  for (const range of ranges) {
    if (range === header) continue;
    for (const entry of rangeEntries(path, range)) {
      const key = JSON.stringify([entry.msgctxt ?? "", entry.msgid]);
      if (seen.has(key)) return range.line;
      seen.add(key);
    }
    try {
      po.parse([header?.source, range.source].filter(Boolean).join("\n\n"), { validation: true });
    } catch {
      return range.line;
    }
  }
  return undefined;
}

function parseCatalogue(path: string, source: string, validation: boolean, firstLine = FIRST_LINE) {
  try {
    return po.parse(source, { validation });
  } catch (error) {
    const line = lineNumber(error);
    throw invalidCatalogue(path, error, line === undefined ? firstLine : firstLine + line - FIRST_LINE);
  }
}

function lineNumber(error: unknown): number | undefined {
  return error instanceof Error && "lineNumber" in error && typeof error.lineNumber === "number"
    ? error.lineNumber
    : undefined;
}

function invalidCatalogue(path: string, error: unknown, line: number): Exit {
  const reason = error instanceof Error ? error.message : "Invalid catalogue";
  return syntaxNotUnderstood("Unsupported or invalid gettext syntax", path, { line }, reason);
}
