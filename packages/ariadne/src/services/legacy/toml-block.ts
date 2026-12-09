import { Exit } from "@r5n/cli-core";

const BEGIN = "# ari:begin";
const END = "# ari:end";
const CRLF = "\r\n";
const LF = "\n";
const LEADING_LINE_BREAK = /^\r?\n/;
const TRAILING_CARRIAGE_RETURN = /\r$/;

export function hasTomlBlock(text: string | null): boolean {
  return (text ?? "").split(LF).some((line) => isMarker(line, BEGIN));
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
