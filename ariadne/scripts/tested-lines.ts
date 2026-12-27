import { readFileSync } from "node:fs";
import { join } from "node:path";

type Scope = Record<string, unknown>;

const TESTS = "packages/ariadne/tests";
const FILES = [
  "hooks/shell",
  "hooks/shell-mentions",
  "hooks/shell-mentions-text",
  "hooks/people-only",
  "hooks/user-scope-guards",
  "hooks/approve-dialog",
  "hooks/never-ask",
  "hooks/shell-braces",
  "hooks/update-guard",
  "hooks/write-ari-paths",
  "cli/hooks",
];
const NESTED_BRACES = 5;
const braces = (levels: number): string =>
  levels === 0 ? String.raw`\{[^{}]*\}` : String.raw`\{(?:[^{}]|${braces(levels - 1)})*\}`;
const LITERAL = new RegExp(
  [
    String.raw`\/\/[^\n]*`,
    String.raw`\/\*[\s\S]*?\*\/`,
    String.raw`"(?:[^"\\\n]|\\.)*"`,
    String.raw`'(?:[^'\\\n]|\\.)*'`,
    `\`(?:[^\`\\\\$]|\\\\[\\s\\S]|\\$(?!\\{)|\\$${braces(NESTED_BRACES)})*\``,
  ].join("|"),
  "g",
);
const CONSTANT = /^const (\w+)(?:: [^=\n]+)? = ([\s\S]*?)(?: as const)?;$/gm;
const SHELL_SIGN = /[\s;&|<>$`(){}]/;
const PROGRAM = "{ari}";
const PROGRAMS = ["ari", "ariadne"];
const TASK = "add-the-feature";
const HOME = "<dir>/home";
const MANY_GROUPS = 30;
const at = (name: string) => ({ parent: "<dir>", root: `<dir>/${name}` });
const PLACES: Scope = {
  base: "<dir>",
  files: "dist/file-0.js dist/file-1.js",
  groups: "{a,b}".repeat(MANY_GROUPS),
  home: HOME,
  id: TASK,
  idle: at("idle"),
  join,
  other: at("other"),
  outside: "<dir>/plain",
  path: `${HOME}/.ari/agent-approvals.json`,
  repo: at("work"),
  scratch: "<dir>/plain",
  script: "<dir>/plain/fix.py",
  shared: at("work"),
  state: "<dir>/dotfiles/ari",
  task: TASK,
};
const MARKS: [string, string][] = [
  ["@TASK@", TASK],
  ["@SCRATCH@", "<dir>/plain"],
  ["@ROOT@", "<dir>/work"],
  ["@OTHER@", "<dir>/other"],
  ["@IDLE@", "<dir>/idle"],
  ["$ROOT", "<dir>/work"],
  ["{home}", HOME],
];

function evaluated(source: string, scope: Scope): unknown {
  try {
    return new Function(...Object.keys(scope), `return (${source});`)(...Object.values(scope));
  } catch {
    return;
  }
}

function linesIn(source: string): string[] {
  const scope = { ...PLACES };
  for (const [, name = "", value = ""] of source.matchAll(CONSTANT)) {
    const known = evaluated(value, scope);
    if (known !== undefined) scope[name] = known;
  }
  const literals = [...source.matchAll(LITERAL)].map(([literal]) => evaluated(literal, scope));
  return [...Object.values(scope), ...literals].filter((text): text is string => typeof text === "string");
}

const filled = (line: string): string => MARKS.reduce((text, [mark, value]) => text.replaceAll(mark, value), line);

export function testedLines(checkout: string): string[] {
  const lines = FILES.flatMap((name) => linesIn(readFileSync(join(checkout, TESTS, `${name}.test.ts`), "utf8")));
  const named = lines.map(filled).flatMap((line) => PROGRAMS.map((name) => line.replaceAll(PROGRAM, name)));
  return [...new Set(named.filter((line) => SHELL_SIGN.test(line)))];
}
