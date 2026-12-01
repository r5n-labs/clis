import { isDeepStrictEqual } from "node:util";
import { Exit } from "@r5n/cli-core";

export type TomlBlock = { file: string; table: readonly string[]; lines: readonly string[]; value: unknown };

const BEGIN = "# ari:begin";
const END = "# ari:end";
const CRLF = "\r\n";
const LF = "\n";
const FAILURE_EXIT_CODE = 1;
const LEADING_LINE_BREAK = /^\r?\n/;
const TRAILING_CARRIAGE_RETURN = /\r$/;

export function hasTomlBlock(text: string | null): boolean {
  return (text ?? "").split(LF).some((line) => isMarker(line, BEGIN));
}

export function withTomlBlock(text: string | null, block: TomlBlock): string {
  const current = text ?? "";
  parseToml(block.file, current);
  const newline = current.includes(CRLF) ? CRLF : LF;
  const rendered = [`${BEGIN} managed by 'ari mcp install'; 'ari mcp uninstall' removes it`, ...block.lines, END].join(
    newline,
  );
  const span = blockSpan(block.file, current);
  if (span === null && valueAt(parseToml(block.file, current), block.table) !== undefined) {
    throw new Exit(
      `${block.file} already defines [${block.table.join(".")}] outside ari's managed block`,
      `Remove that table from ${block.file}, or keep it and do not install ari's`,
    );
  }
  const next =
    span === null
      ? appended(current, rendered, newline)
      : current.slice(0, span.start) + rendered + current.slice(span.end);
  let parsed: unknown;
  try {
    parsed = parseToml(block.file, next);
  } catch (error) {
    throw new Exit(
      `ari cannot add [${block.table.join(".")}] to ${block.file} without breaking it`,
      `Add the table yourself:\n${block.lines.join(LF)}`,
      FAILURE_EXIT_CODE,
      { cause: error },
    );
  }
  if (isDeepStrictEqual(valueAt(parsed, block.table), block.value)) return next;
  throw new Exit(
    `ari cannot add [${block.table.join(".")}] to ${block.file}: the file defines it in another way`,
    `Add the table yourself:\n${block.lines.join(LF)}`,
  );
}

export function withoutTomlBlock(file: string, text: string): string | null {
  const span = blockSpan(file, text);
  if (span === null) return text;
  const before = text.slice(0, span.start);
  const after = text.slice(span.end).replace(LEADING_LINE_BREAK, "");
  const trimmed = before.endsWith(`${CRLF}${CRLF}`)
    ? before.slice(0, -CRLF.length)
    : before.endsWith(`${LF}${LF}`)
      ? before.slice(0, -LF.length)
      : before;
  const remaining = trimmed + after;
  return remaining.trim().length === 0 ? null : remaining;
}

function appended(text: string, block: string, newline: string): string {
  if (text.length === 0) return `${block}${newline}`;
  const ended = text.endsWith(LF) ? text : `${text}${newline}`;
  return `${ended}${newline}${block}${newline}`;
}

function blockSpan(file: string, text: string): { start: number; end: number } | null {
  const markers: { kind: string; start: number; end: number }[] = [];
  let offset = 0;
  for (const line of text.split(LF)) {
    const end = offset + line.replace(TRAILING_CARRIAGE_RETURN, "").length;
    if (isMarker(line, BEGIN)) markers.push({ end, kind: BEGIN, start: offset });
    else if (isMarker(line, END)) markers.push({ end, kind: END, start: offset });
    offset += line.length + LF.length;
  }
  const [begin, end] = markers;
  if (begin === undefined) return null;
  if (markers.length !== 2 || begin.kind !== BEGIN || end?.kind !== END) {
    throw new Exit(
      `${file} has a damaged ari block: expect one '${BEGIN}' line followed by one '${END}' line`,
      `Remove the ari marker lines and the lines between them from ${file}, then run the command again`,
    );
  }
  return { end: end.end, start: begin.start };
}

function isMarker(line: string, marker: string): boolean {
  const text = line.trim();
  return text === marker || text.startsWith(`${marker} `);
}

function parseToml(file: string, text: string): unknown {
  try {
    return Bun.TOML.parse(text);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Exit(`${file} is not valid TOML (${reason})`, `Fix ${file}, then run the command again`);
  }
}

function valueAt(value: unknown, path: readonly string[]): unknown {
  return path.reduce<unknown>(
    (current, key) =>
      typeof current === "object" && current !== null ? (current as Record<string, unknown>)[key] : undefined,
    value,
  );
}
