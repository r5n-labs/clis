export type ShellCommand = {
  before: string;
  separators: string[];
  words: string[];
  inputs: string[];
  outputs: string[];
  documents: string[];
  expanded: string[];
  verbatim: string[];
  literal: boolean;
};
export type GitCall = {
  subcommand: string;
  args: string[];
  directories: string[];
  workTree: string | null;
  gitDirectory: boolean;
};

type Heredoc = { command: ShellCommand; delimiter: string; quoted: boolean; tabs: boolean };
type WordList = "words" | "inputs" | "outputs" | "documents";

const TOKEN = new RegExp(
  [
    /\\\n/,
    /\\(?<escaped>[\s\S])/,
    /(?<![^ \t\r\n;&|()])#[^\n]*/,
    /'(?<single>[^']*)'?/,
    /"(?<double>(?:[^"\\$]+|\\[\s\S]|\$\(cat <<-?[ \t]*["']?(?<mark>\w+)[^\n]*\n[\s\S]*?\n[ \t]*\k<mark>\n\s*\)|\$)*)"?/,
    /\(\((?<arithmetic>(?:[^()\n]|\([^()\n]*\))*)\)\)/,
    /<<(?!<)(?<tabs>-?)[ \t]*(?<delimiter>(?:'[^'\n]*'|"[^"\n]*"|\\.|[^ \t\r\n'"\\`;&|()<>])+)/,
    /(?:(?<![^ \t\r\n;&|()<>])\d+)?[<>]&[ \t]*(?:\d+-?|-)(?![^ \t\r\n;&|()<>])/,
    /(?<output>(?:&|(?<![^ \t\r\n;&|()<>])\d+)?>(?!\()[>|&]?)/,
    /(?<input><<<|(?:(?<![^ \t\r\n;&|()<>])\d+)?<(?!\()>?)/,
    /(?<separator>&&|\|\||\|&|;;|[<>]?\(|[;&|)\n`])/,
    /(?<blank>[ \t\r]+)/,
    /(?<plain>[^ \t\r\n'"\\`;&|()<>#]+|[\s\S])/,
  ]
    .map(({ source }) => source)
    .join("|"),
  "y",
);
const BLANK = /[ \t\r\n]/;
const HEREDOC_TEXT = /\$\(cat <<-?[ \t]*(["'])(\w+)\1\n[\s\S]*?\n[ \t]*\2\n\s*\)/g;
const ESCAPE = /\\[\s\S]/g;
const DOUBLE_ESCAPE = /\\([$`"\\\n])/g;
const EXPANSION = /[$`]/;
const LIVE_SUBSTITUTION = /\$\(|`/;
const DYNAMIC = /[$*?[]|\{./;
const HOME = "~";
const QUOTING = /['"\\]/g;
const QUOTED_DELIMITER = /['"\\]/;
const LEADING_TABS = /^\t+/;
const NEWLINE = "\n";
const HERE_STRING = "<<<";
const SUBSTITUTION = /[(`]/;
const KEPT_DOLLAR = "$";
const ESCAPED_DOLLAR = /\\\$/;
const GIT_VALUED = new Set(["-C", "-c", "--config-env", "--exec-path", "--git-dir", "--namespace", "--work-tree"]);
const GIT_DIRECTORY_OPTION = "-C";
const GIT_WORK_TREE_OPTION = "--work-tree";
const GIT_WORK_TREE_VALUE = "--work-tree=";
const GIT_DIR_OPTION = /^--git-dir(?:=|$)/;

export const SHELL = /^(?:ba|da|fi|k|z)?sh$/;
export const SHELL_CODE = /^-[a-z]*c$/;
export const INTERPRETER = /^(?:bun|deno|node|perl|php|python|ruby|ts-node|tsx)[\d.]*$/;

export function shellCommands(text: string): ShellCommand[] {
  const commands: ShellCommand[] = [];
  const heredocs: Heredoc[] = [];
  let command = emptyCommand("", []);
  let list: WordList = "words";
  let word: string | null = null;
  let live = false;
  let unexpanded = false;
  let index = 0;

  const append = (part: string, literal: boolean, substitutes = false, keepsDollar = false): void => {
    word = (word ?? "") + part;
    live ||= substitutes;
    unexpanded ||= keepsDollar;
    command.literal &&= literal;
  };
  const endWord = (next: WordList = "words"): void => {
    if (word !== null) command[list].push(word);
    if (word !== null && live) command.expanded.push(word);
    if (word !== null && unexpanded) command.verbatim.push(word);
    word = null;
    live = false;
    unexpanded = false;
    list = next;
  };
  const endCommand = (separator: string): void => {
    endWord();
    command.literal &&= !SUBSTITUTION.test(separator);
    const kept = hasParts(command) || heredocs.some((heredoc) => heredoc.command === command);
    if (kept) commands.push(command);
    command = emptyCommand(separator, kept ? [separator] : [...command.separators, separator]);
  };

  while (index < text.length) {
    TOKEN.lastIndex = index;
    const match = TOKEN.exec(text);
    if (match === null) break;
    const { arithmetic, blank, delimiter, double, escaped, input, output, plain, separator, single, tabs } =
      match.groups ?? {};
    index += match[0].length;
    if (escaped !== undefined) append(escaped, true, false, escaped === KEPT_DOLLAR);
    else if (single !== undefined) append(single, true, false, single.includes(KEPT_DOLLAR));
    else if (double !== undefined) {
      append(unescaped(double), isFixed(double), substitutes(double), ESCAPED_DOLLAR.test(double));
    } else if (arithmetic !== undefined) append(arithmetic, false);
    else if (plain !== undefined) append(plain, !DYNAMIC.test(plain) && (word !== null || !plain.startsWith(HOME)));
    else if (blank !== undefined && word !== null) endWord();
    else if (output !== undefined) endWord("outputs");
    else if (input !== undefined) endWord(input === HERE_STRING ? "documents" : "inputs");
    else if (delimiter !== undefined) {
      endWord();
      heredocs.push({
        command,
        delimiter: delimiter.replace(QUOTING, ""),
        quoted: QUOTED_DELIMITER.test(delimiter),
        tabs: tabs !== "",
      });
    } else if (separator !== undefined) {
      if (separator === NEWLINE) {
        for (const heredoc of heredocs.splice(0)) {
          const { body, end } = heredocBody(text, index, heredoc);
          heredoc.command.documents.push(body);
          if (!heredoc.quoted && substitutes(body)) heredoc.command.expanded.push(body);
          if (heredoc.quoted ? body.includes(KEPT_DOLLAR) : ESCAPED_DOLLAR.test(body)) {
            heredoc.command.verbatim.push(body);
          }
          index = end;
        }
      }
      endCommand(separator);
    }
  }
  endCommand("");
  return commands;
}

export function everyCommand(text: string): ShellCommand[] {
  return shellCommands(text).flatMap((command) => [
    command,
    ...[...command.words, ...command.inputs, ...command.documents]
      .filter((word) => BLANK.test(word))
      .flatMap(everyCommand),
  ]);
}

export function gitCall(args: readonly string[]): GitCall | null {
  const directories: string[] = [];
  let workTree: string | null = null;
  let gitDirectory = false;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? "";
    if (!arg.startsWith("-")) {
      return { args: args.slice(index + 1), directories, gitDirectory, subcommand: arg, workTree };
    }
    gitDirectory ||= GIT_DIR_OPTION.test(arg);
    if (arg.startsWith(GIT_WORK_TREE_VALUE)) workTree = arg.slice(GIT_WORK_TREE_VALUE.length);
    if (GIT_VALUED.has(arg)) index += 1;
    if (arg === GIT_DIRECTORY_OPTION) directories.push(args[index] ?? "");
    if (arg === GIT_WORK_TREE_OPTION) workTree = args[index] ?? "";
  }
  return null;
}

export function baseName(word: string): string {
  return word.slice(word.lastIndexOf("/") + 1);
}

function emptyCommand(before: string, separators: string[]): ShellCommand {
  return {
    before,
    documents: [],
    expanded: [],
    inputs: [],
    literal: true,
    outputs: [],
    separators,
    verbatim: [],
    words: [],
  };
}

function hasParts({ documents, inputs, outputs, words }: ShellCommand): boolean {
  return words.length + inputs.length + outputs.length + documents.length > 0;
}

function isFixed(text: string): boolean {
  return !EXPANSION.test(withoutQuotedText(text));
}

function substitutes(text: string): boolean {
  return LIVE_SUBSTITUTION.test(withoutQuotedText(text));
}

function withoutQuotedText(text: string): string {
  return text.replace(HEREDOC_TEXT, "").replace(ESCAPE, "");
}

function unescaped(text: string): string {
  return text.replace(DOUBLE_ESCAPE, (_, char: string) => (char === NEWLINE ? "" : char));
}

function heredocBody(text: string, start: number, { delimiter, tabs }: Heredoc): { body: string; end: number } {
  for (let index = start; index < text.length; ) {
    const newline = text.indexOf(NEWLINE, index);
    const end = newline === -1 ? text.length : newline;
    const line = text.slice(index, end);
    if ((tabs ? line.replace(LEADING_TABS, "") : line) === delimiter) return { body: text.slice(start, index), end };
    index = end + 1;
  }
  return { body: text.slice(start), end: text.length };
}
