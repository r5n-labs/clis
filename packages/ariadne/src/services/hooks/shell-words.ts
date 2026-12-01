const SEPARATORS = new Set([";", "&", "|", "\n", "(", ")", "`"]);
const BLANKS = new Set([" ", "\t", "\r"]);
const REDIRECTIONS = new Set(["<", ">"]);
const NEWLINE = "\n";
const BACKTICK = "`";
const COMMAND_SUBSTITUTION = "$(";
const EXPANSION = "$";
const DYNAMIC = "\u0000";
const HEREDOC = "<<";
const HERE_STRING = "<<<";
const HEREDOC_STRIP_TABS = "-";
const LEADING_TABS = /^\t+/;
const SHELLS = new Set(["sh", "bash", "zsh", "dash", "ksh", "ash", "fish"]);
const WRAPPERS = new Set([...SHELLS, "eval"]);
const ARI_BINARIES = new Set(["ari", "ariadne"]);
const APPROVE_COMMAND = "approve";
const GIT_BINARY = "git";
const COMMIT_COMMAND = "commit";
const END_OF_OPTIONS = "--";
const NO_VERIFY = "--no-verify";
const SHORTEST_NO_VERIFY = "--no-veri";
const NO_VERIFY_SHORT = "n";
const GIT_OPTIONS_WITH_VALUE = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path"]);
const COMMIT_SHORT_OPTIONS_WITH_VALUE = new Set(["m", "F", "c", "C", "t"]);
const COMMIT_SHORT_OPTIONS_WITH_ATTACHED_VALUE = new Set(["S", "u"]);
const COMMIT_LONG_OPTIONS_WITH_VALUE = new Set([
  "--message",
  "--file",
  "--author",
  "--date",
  "--template",
  "--reuse-message",
  "--reedit-message",
  "--fixup",
  "--squash",
  "--cleanup",
  "--trailer",
  "--pathspec-from-file",
]);

type Quote = "'" | '"';
type Closer = ")" | "`";
type Heredoc = { delimiter: string; literal: boolean; stripTabs: boolean; owner: string[] };
type Scan = { segments: string[][]; words: string[]; word: string; started: boolean; heredocs: Heredoc[] };

function commandSegments(command: string): string[][] {
  const segments: string[][] = [];
  scanCommand(command, 0, null, segments);
  return segments;
}

function scanCommand(text: string, start: number, closer: Closer | null, segments: string[][]): number {
  const scan: Scan = { heredocs: [], segments, started: false, word: "", words: [] };
  let quote: Quote | null = null;
  let depth = 0;
  let index = start;
  for (; index < text.length; index += 1) {
    const char = text.charAt(index);
    if (quote === "'") {
      if (char === "'") quote = null;
      else scan.word += char;
      continue;
    }
    if (char === "\\" && index + 1 < text.length) {
      index += 1;
      appendChar(scan, text.charAt(index));
      continue;
    }
    if (quote === null && char === closer && (closer === "`" || depth === 0)) break;
    const opener = substitutionAt(text, index);
    if (opener !== null) {
      index = scanCommand(text, index + opener.length, closerOf(opener), segments);
      appendChar(scan, DYNAMIC);
      continue;
    }
    if (char === EXPANSION) {
      appendChar(scan, DYNAMIC);
      continue;
    }
    if (quote === '"') {
      if (char === '"') quote = null;
      else scan.word += char;
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      scan.started = true;
    } else if (text.startsWith(HEREDOC, index) && !text.startsWith(HERE_STRING, index)) {
      index = readHeredoc(text, index, scan) - 1;
    } else if (char === NEWLINE) {
      endSegment(scan);
      index = readHeredocBodies(text, index + 1, scan) - 1;
    } else if (char === "(") {
      depth += 1;
      endSegment(scan);
    } else if (char === ")") {
      depth = Math.max(0, depth - 1);
      endSegment(scan);
    } else if (BLANKS.has(char)) endWord(scan);
    else if (SEPARATORS.has(char)) endSegment(scan);
    else appendChar(scan, char);
  }
  endSegment(scan);
  return index;
}

function substitutionAt(text: string, index: number): string | null {
  if (text.startsWith(COMMAND_SUBSTITUTION, index)) return COMMAND_SUBSTITUTION;
  return text.charAt(index) === BACKTICK ? BACKTICK : null;
}

function closerOf(opener: string): Closer {
  return opener === BACKTICK ? BACKTICK : ")";
}

function readHeredoc(text: string, start: number, scan: Scan): number {
  endWord(scan);
  let index = start + HEREDOC.length;
  const stripTabs = text.charAt(index) === HEREDOC_STRIP_TABS;
  if (stripTabs) index += 1;
  while (BLANKS.has(text.charAt(index))) index += 1;
  let delimiter = "";
  let literal = false;
  let quote: Quote | null = null;
  for (; index < text.length; index += 1) {
    const char = text.charAt(index);
    if (quote !== null) {
      if (char === quote) quote = null;
      else delimiter += char;
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      literal = true;
    } else if (char === "\\") {
      literal = true;
      index += 1;
      delimiter += text.charAt(index);
    } else if (BLANKS.has(char) || SEPARATORS.has(char) || REDIRECTIONS.has(char)) break;
    else delimiter += char;
  }
  if (delimiter.length > 0) scan.heredocs.push({ delimiter, literal, owner: scan.words, stripTabs });
  return index;
}

function readHeredocBodies(text: string, start: number, scan: Scan): number {
  let index = start;
  for (const heredoc of scan.heredocs) {
    const lines: string[] = [];
    while (index < text.length) {
      const newline = text.indexOf(NEWLINE, index);
      const end = newline === -1 ? text.length : newline;
      const line = text.slice(index, end);
      index = end + 1;
      if ((heredoc.stripTabs ? line.replace(LEADING_TABS, "") : line) === heredoc.delimiter) break;
      lines.push(line);
    }
    const body = lines.join(NEWLINE);
    if (heredoc.owner.some((word) => SHELLS.has(baseName(word)))) scanCommand(body, 0, null, scan.segments);
    else if (!heredoc.literal) scanSubstitutions(body, scan.segments);
  }
  scan.heredocs = [];
  return Math.min(index, text.length);
}

function scanSubstitutions(text: string, segments: string[][]): void {
  for (let index = 0; index < text.length; index += 1) {
    if (text.charAt(index) === "\\") {
      index += 1;
      continue;
    }
    const opener = substitutionAt(text, index);
    if (opener !== null) index = scanCommand(text, index + opener.length, closerOf(opener), segments);
  }
}

function expandedSegments(command: string): string[][] {
  return commandSegments(command).flatMap((words) => {
    const wrapper = words.findIndex((word) => WRAPPERS.has(baseName(word)) || isDynamic(word));
    if (wrapper === -1) return [words];
    return [words, ...expandedSegments(words.slice(wrapper + 1).join(" "))];
  });
}

export function runsAriApprove(command: string): boolean {
  return expandedSegments(command).some((words) =>
    words.some(
      (word, index) =>
        (ARI_BINARIES.has(baseName(word)) || isDynamic(word)) && firstOperand(words, index + 1) === APPROVE_COMMAND,
    ),
  );
}

export function skipsCommitHooks(command: string): boolean {
  return expandedSegments(command).some((words) =>
    words.some((word, index) => {
      if (baseName(word) !== GIT_BINARY && !isDynamic(word)) return false;
      const commit = gitSubcommandIndex(words, index + 1);
      return commit !== null && words[commit] === COMMIT_COMMAND && hasNoVerify(words.slice(commit + 1));
    }),
  );
}

function appendChar(scan: Scan, char: string): void {
  scan.word += char;
  scan.started = true;
}

function endWord(scan: Scan): void {
  if (scan.started) scan.words.push(scan.word);
  scan.word = "";
  scan.started = false;
}

function endSegment(scan: Scan): void {
  endWord(scan);
  if (scan.words.length > 0) scan.segments.push(scan.words);
  scan.words = [];
}

function isDynamic(word: string): boolean {
  return word.includes(DYNAMIC);
}

function baseName(word: string): string {
  return word.slice(word.lastIndexOf("/") + 1);
}

function firstOperand(words: readonly string[], from: number): string | undefined {
  return words.slice(from).find((word) => !word.startsWith("-"));
}

function gitSubcommandIndex(words: readonly string[], from: number): number | null {
  for (let index = from; index < words.length; index += 1) {
    const word = words[index] ?? "";
    if (!word.startsWith("-")) return index;
    if (GIT_OPTIONS_WITH_VALUE.has(word)) index += 1;
  }
  return null;
}

function hasNoVerify(options: readonly string[]): boolean {
  for (let index = 0; index < options.length; index += 1) {
    const option = options[index] ?? "";
    if (option === END_OF_OPTIONS) return false;
    if (option.startsWith("--")) {
      if (option.length >= SHORTEST_NO_VERIFY.length && NO_VERIFY.startsWith(option)) return true;
      if (COMMIT_LONG_OPTIONS_WITH_VALUE.has(option)) index += 1;
      continue;
    }
    if (!option.startsWith("-")) continue;
    const cluster = scanShortCluster(option.slice(1));
    if (cluster === "no-verify") return true;
    if (cluster === "value-follows") index += 1;
  }
  return false;
}

function scanShortCluster(cluster: string): "no-verify" | "value-follows" | "flags" {
  for (let index = 0; index < cluster.length; index += 1) {
    const letter = cluster.charAt(index);
    if (letter === NO_VERIFY_SHORT) return "no-verify";
    if (COMMIT_SHORT_OPTIONS_WITH_ATTACHED_VALUE.has(letter)) return "flags";
    if (COMMIT_SHORT_OPTIONS_WITH_VALUE.has(letter)) return index === cluster.length - 1 ? "value-follows" : "flags";
  }
  return "flags";
}
