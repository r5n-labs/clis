export type Footprint = { scope: readonly string[]; lock: readonly string[] };

const SEPARATOR = "/";
const ESCAPE = "\\";
const WILDCARDS = new Set(["*", "?", "[", "{"]);
const STATE_DIRECTORY = ".ari";

export function staticPrefix(glob: string): string {
  const kept: string[] = [];
  for (const segment of glob.split(SEPARATOR)) {
    const literal = literalSegment(segment);
    if (literal === null) break;
    if (literal.length > 0) kept.push(literal);
  }
  return kept.join(SEPARATOR);
}

export function prefixesMeet(left: string, right: string): boolean {
  if (left.length === 0 || right.length === 0 || left === right) return true;
  return right.startsWith(`${left}${SEPARATOR}`) || left.startsWith(`${right}${SEPARATOR}`);
}

export function globsMeet(left: string, right: string): boolean {
  return prefixesMeet(staticPrefix(left), staticPrefix(right));
}

export function tasksConflict(left: Footprint, right: Footprint): boolean {
  const leftScope = outsideState(left.scope);
  const rightScope = outsideState(right.scope);
  return (
    anyMeet(leftScope, [...rightScope, ...outsideState(right.lock)]) || anyMeet(rightScope, outsideState(left.lock))
  );
}

function anyMeet(globs: readonly string[], others: readonly string[]): boolean {
  return globs.some((glob) => others.some((other) => globsMeet(glob, other)));
}

function outsideState(globs: readonly string[]): string[] {
  return globs.filter((glob) => {
    const prefix = staticPrefix(glob);
    return prefix !== STATE_DIRECTORY && !prefix.startsWith(`${STATE_DIRECTORY}${SEPARATOR}`);
  });
}

function literalSegment(segment: string): string | null {
  let literal = "";
  for (let index = 0; index < segment.length; index++) {
    const char = segment[index] ?? "";
    if (char === ESCAPE) {
      index++;
      literal += segment[index] ?? "";
      continue;
    }
    if (WILDCARDS.has(char)) return null;
    literal += char;
  }
  return literal;
}
