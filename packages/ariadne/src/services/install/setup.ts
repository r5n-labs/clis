import { UsageError } from "@r5n/cli-core";

type Word = { text: string; plain: number; quoted: boolean; started: boolean };
type Step = { word: Word; next: number };

const SPACE = " ";
const TAB = "\t";
const LINE_BREAK = "\n";
const DOUBLE_QUOTE = '"';
const SINGLE_QUOTE = "'";
const ESCAPE = "\\";
const ESCAPE_LENGTH = 2;
const DOLLAR = "$";
const BACKQUOTE = "`";
const EXPANSION_OPENERS: ReadonlySet<string> = new Set(["(", "{"]);
const OPERATOR_CHARACTERS: ReadonlySet<string> = new Set(["|", "&", ";", "<", ">"]);
const SHELL_CHARACTERS: ReadonlySet<string> = new Set(["(", ")", "*", "?", "[", "{", "}"]);
const WORD_START_CHARACTERS: ReadonlySet<string> = new Set(["~", "#"]);
const ESCAPED_IN_DOUBLE_QUOTES: ReadonlySet<string> = new Set([DOLLAR, BACKQUOTE, DOUBLE_QUOTE, ESCAPE, LINE_BREAK]);
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;
const EMPTY_WORD: Word = { plain: 0, quoted: false, started: false, text: "" };
const EMPTY_HINT = 'Pass one command, for example --run-setup "bun install --frozen-lockfile"';
const EMPTY_ARGUMENT_HINT = "Remove the empty quotes: run.setup takes no empty argument";
const UNCLOSED_HINT = "Close the quote, or pass a command without shell quoting";
const BACKSLASH_HINT = "Remove it, or quote it as '\\'";
const SHELL_HINT =
  "run.setup runs one command without a shell: quote the character, or wrap the command in sh -c '<command>' or a script";

export function parseSetupCommand(text: string): string[] {
  const argv: string[] = [];
  let word = EMPTY_WORD;
  let index = 0;
  while (index < text.length) {
    const char = text.charAt(index);
    if (char === SPACE || char === TAB) {
      if (word.started) argv.push(finished(word, argv.length === 0));
      word = EMPTY_WORD;
      index += 1;
      continue;
    }
    const step = unquotedStep(text, index, word);
    word = step.word;
    index = step.next;
  }
  if (word.started) argv.push(finished(word, argv.length === 0));
  if (argv.length === 0) throw new UsageError("--run-setup needs a command", EMPTY_HINT);
  return argv;
}

function unquotedStep(text: string, index: number, word: Word): Step {
  const char = text.charAt(index);
  if (char === SINGLE_QUOTE) return singleQuoted(text, index + 1, word);
  if (char === DOUBLE_QUOTE) return doubleQuoted(text, index + 1, word);
  if (char === ESCAPE) return escaped(text, index, word);
  refuseShellSyntax(text, index, word.started);
  const plain = word.quoted ? word.plain : word.plain + 1;
  return { next: index + 1, word: { ...word, plain, started: true, text: word.text + char } };
}

function singleQuoted(text: string, start: number, word: Word): Step {
  const end = text.indexOf(SINGLE_QUOTE, start);
  if (end < 0) throw unclosedQuote();
  return { next: end + 1, word: quoted(word, text.slice(start, end)) };
}

function doubleQuoted(text: string, start: number, word: Word): Step {
  let content = "";
  let index = start;
  while (index < text.length) {
    const char = text.charAt(index);
    if (char === DOUBLE_QUOTE) return { next: index + 1, word: quoted(word, content) };
    if (char === DOLLAR || char === BACKQUOTE) throw shellSyntax(expansionAt(text, index));
    const next = text.charAt(index + 1);
    if (char === ESCAPE && ESCAPED_IN_DOUBLE_QUOTES.has(next)) {
      content += next === LINE_BREAK ? "" : next;
      index += ESCAPE_LENGTH;
      continue;
    }
    content += char;
    index += 1;
  }
  throw unclosedQuote();
}

function escaped(text: string, index: number, word: Word): Step {
  if (index + 1 >= text.length) throw new UsageError("--run-setup ends with a lone backslash", BACKSLASH_HINT);
  const next = text.charAt(index + 1);
  return { next: index + ESCAPE_LENGTH, word: next === LINE_BREAK ? word : quoted(word, next) };
}

function quoted(word: Word, content: string): Word {
  return { ...word, quoted: true, started: true, text: word.text + content };
}

function refuseShellSyntax(text: string, index: number, started: boolean): void {
  const char = text.charAt(index);
  if (char === LINE_BREAK) throw new UsageError("--run-setup holds a line break, which needs a shell", SHELL_HINT);
  if (OPERATOR_CHARACTERS.has(char)) throw shellSyntax(operatorAt(text, index));
  if (char === DOLLAR || char === BACKQUOTE) throw shellSyntax(expansionAt(text, index));
  if (SHELL_CHARACTERS.has(char) || (!started && WORD_START_CHARACTERS.has(char))) throw shellSyntax(char);
}

function operatorAt(text: string, index: number): string {
  let end = index;
  while (end < text.length && OPERATOR_CHARACTERS.has(text.charAt(end))) end += 1;
  return text.slice(index, end);
}

function expansionAt(text: string, index: number): string {
  const char = text.charAt(index);
  const next = text.charAt(index + 1);
  return char === DOLLAR && EXPANSION_OPENERS.has(next) ? `${char}${next}` : char;
}

function finished(word: Word, first: boolean): string {
  if (word.text.trim().length === 0) throw new UsageError("--run-setup has an empty argument", EMPTY_ARGUMENT_HINT);
  const assignment = first ? ASSIGNMENT.exec(word.text) : null;
  if (assignment !== null && assignment[0].length <= word.plain) {
    throw new UsageError(
      `--run-setup starts with the variable assignment '${word.text}', which needs a shell`,
      SHELL_HINT,
    );
  }
  return word.text;
}

function shellSyntax(found: string): UsageError {
  return new UsageError(`--run-setup holds '${found}', which needs a shell`, SHELL_HINT);
}

function unclosedQuote(): UsageError {
  return new UsageError("--run-setup has an unclosed quote", UNCLOSED_HINT);
}
