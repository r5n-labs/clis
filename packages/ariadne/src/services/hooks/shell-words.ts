export type ShellCommand = { before: string; words: string[]; inputs: string[]; outputs: string[]; literal: boolean };
type GitCall = { subcommand: string; args: string[]; directories: string[] };

type Heredoc = { delimiter: string; tabs: boolean };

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
const DYNAMIC = /[$*?[]|\{./;
const HOME = "~";
const QUOTING = /['"\\]/g;
const LEADING_TABS = /^\t+/;
const NEWLINE = "\n";
const SUBSTITUTION = /[(`]/;
const GIT_VALUED = new Set(["-C", "-c", "--config-env", "--exec-path", "--git-dir", "--namespace", "--work-tree"]);
const GIT_DIRECTORY_OPTION = "-C";

export function shellCommands(text: string): ShellCommand[] {
  const commands: ShellCommand[] = [];
  const heredocs: Heredoc[] = [];
  let command = emptyCommand("");
  let list: "words" | "inputs" | "outputs" = "words";
  let word: string | null = null;
  let index = 0;

  const append = (part: string, literal: boolean): void => {
    word = (word ?? "") + part;
    command.literal &&= literal;
  };
  const endWord = (next: typeof list = "words"): void => {
    if (word !== null) command[list].push(word);
    word = null;
    list = next;
  };
  const endCommand = (separator: string): void => {
    endWord();
    command.literal &&= !SUBSTITUTION.test(separator);
    if (command.words.length + command.inputs.length + command.outputs.length > 0) commands.push(command);
    command = emptyCommand(separator);
  };

  while (index < text.length) {
    TOKEN.lastIndex = index;
    const match = TOKEN.exec(text);
    if (match === null) break;
    const { arithmetic, blank, delimiter, double, escaped, input, output, plain, separator, single, tabs } =
      match.groups ?? {};
    index += match[0].length;
    if (escaped !== undefined) append(escaped, true);
    else if (single !== undefined) append(single, true);
    else if (double !== undefined) append(unescaped(double), isFixed(double));
    else if (arithmetic !== undefined) append(arithmetic, false);
    else if (plain !== undefined) append(plain, !DYNAMIC.test(plain) && (word !== null || !plain.startsWith(HOME)));
    else if (blank !== undefined && word !== null) endWord();
    else if (output !== undefined) endWord("outputs");
    else if (input !== undefined) endWord("inputs");
    else if (delimiter !== undefined) {
      endWord();
      heredocs.push({ delimiter: delimiter.replace(QUOTING, ""), tabs: tabs !== "" });
    } else if (separator !== undefined) {
      if (separator === NEWLINE) {
        for (const heredoc of heredocs.splice(0)) {
          const { body, end } = heredocBody(text, index, heredoc);
          command.inputs.push(body);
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
    ...[...command.words, ...command.inputs].filter((word) => BLANK.test(word)).flatMap(everyCommand),
  ]);
}

export function gitCall(args: readonly string[]): GitCall | null {
  const directories: string[] = [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? "";
    if (!arg.startsWith("-")) return { args: args.slice(index + 1), directories, subcommand: arg };
    if (GIT_VALUED.has(arg)) index += 1;
    if (arg === GIT_DIRECTORY_OPTION) directories.push(args[index] ?? "");
  }
  return null;
}

export function baseName(word: string): string {
  return word.slice(word.lastIndexOf("/") + 1);
}

function emptyCommand(before: string): ShellCommand {
  return { before, inputs: [], literal: true, outputs: [], words: [] };
}

function isFixed(text: string): boolean {
  return !EXPANSION.test(text.replace(HEREDOC_TEXT, "").replace(ESCAPE, ""));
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
