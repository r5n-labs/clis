import { hasLineBreakOrControl } from "./quote";
import { escapeHidden } from "./visible-text";

const compiled = new Map<string, Bun.Glob>();

const PARENT_SEGMENT = "..";
const ESCAPE = "\\";
const UNWRITABLE_PROBLEM = "holds a line break or control character";

export function matchesAny(path: string, globs: readonly string[]): boolean {
  return globs.some((glob) => compile(glob).match(path));
}

export function shownGlob(glob: string): string {
  return escapeHidden(JSON.stringify(glob));
}

export function writtenGlobProblem(glob: string): string | null {
  return hasLineBreakOrControl(glob) ? UNWRITABLE_PROBLEM : globProblem(glob);
}

export function writtenFileGlobProblem(glob: string): string | null {
  return hasLineBreakOrControl(glob) ? UNWRITABLE_PROBLEM : fileGlobProblem(glob);
}

export function globProblem(glob: string): string | null {
  if (glob.trim().length === 0) return "is empty";
  if (glob !== glob.trim()) return "has leading or trailing white space";
  if (glob.includes("\0")) return "contains a NUL character";
  if (glob.startsWith("!")) return "must not be negated with a leading !";
  if (glob.startsWith("/") || /^[A-Za-z]:[\\/]/.test(glob)) return "must be relative to the repository root";
  if (glob.startsWith("./")) return "must not start with ./";
  if (glob.split("/").includes(PARENT_SEGMENT)) return "must not contain a .. segment";
  return bracketProblem(glob);
}

export function fileGlobProblem(glob: string): string | null {
  const problem = globProblem(glob);
  if (problem !== null) return problem;
  if (glob.endsWith("/")) return "ends with /, so it matches no file; use a pattern such as dir/**";
  return glob.split("/").includes("") ? "has an empty path segment, so it matches no file" : null;
}

function bracketProblem(glob: string): string | null {
  let braces = 0;
  let inClass = false;
  for (let index = 0; index < glob.length; index++) {
    const char = glob[index];
    if (char === ESCAPE) {
      if (index === glob.length - 1) return "ends with a lone backslash";
      index++;
      continue;
    }
    if (inClass) {
      inClass = char !== "]";
      continue;
    }
    if (char === "[") inClass = true;
    if (char === "{") braces++;
    if (char === "}") {
      if (braces === 0) return "has an unmatched }";
      braces--;
    }
  }
  if (inClass) return "has an unclosed [";
  return braces > 0 ? "has an unclosed {" : null;
}

function compile(glob: string): Bun.Glob {
  const cached = compiled.get(glob);
  if (cached) return cached;
  const created = new Bun.Glob(glob);
  compiled.set(glob, created);
  return created;
}
