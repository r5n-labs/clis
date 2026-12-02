export type Option = { flag: string; alias?: string };
export type CommandDescription = { name: string; options: Option[]; commands: CommandDescription[] };
export type CliDescription = { options: Option[]; commands: CommandDescription[] };
export type Vocabulary = {
  cli: CliDescription;
  tools: readonly string[];
  packs: readonly string[];
  gates: readonly string[];
  kinds: readonly string[];
};
export type DriftKind = "command" | "flag" | "tool" | "pack" | "gate" | "kind";
export type Drift = { kind: DriftKind; name: string; where: string };

const FENCE = /^\s*```/;
const CODE_SPAN = /`([^`\n]+)`/g;
const TOOL = /\bari_[a-z]+(?:_[a-z]+)*\b/g;
const WORD = /^[a-z][a-z0-9-]*$/;
const PACK_FIELD = /\bpack:\s*"?([a-z][a-z0-9-]*)"?/g;
const KIND_FIELD = /\bkind:\s*"?([a-z][a-z0-9-]*)"?/g;
const GATE_MENTION = /`([a-z][a-z-]*)`\s+gates?\b/g;
const PACK_LIST = /((?:`[a-z][a-z0-9-]*`(?:,\s*|\s+or\s+|\s+and\s+)?)+)\s+packs?\b/g;
const TABLE_ROW = /^\s*\|(.*)\|\s*$/;
const TABLE_RULE = /^[\s|:-]+$/;
const COMMAND_START = /^(?:\$\s+)?ari(?:\s|$)/;
const PLACEHOLDER = /^[<"'$[(]/;

export function findDrift(text: string, vocabulary: Vocabulary): Drift[] {
  const { fenced, prose } = split(text);
  const lines = [...prose, ...fenced];
  const spans = prose.flatMap(spansOf);
  const commands = [...spans, ...fenced].filter((span) => COMMAND_START.test(span));
  const standalone = spans.filter((span) => span.startsWith("-"));
  return [
    ...commands.flatMap((command) => commandDrift(command, vocabulary)),
    ...standalone.flatMap((span) => standaloneFlagDrift(span, vocabulary)),
    ...toolDrift(text, vocabulary),
    ...packDrift(lines, spans, vocabulary),
    ...gateDrift(lines, vocabulary),
    ...kindDrift([...commands, ...spans], vocabulary),
  ];
}

function split(text: string): { prose: string[]; fenced: string[] } {
  const prose: string[] = [];
  const fenced: string[] = [];
  let inside = false;
  for (const line of text.split("\n")) {
    if (FENCE.test(line)) {
      inside = !inside;
      continue;
    }
    (inside ? fenced : prose).push(line);
  }
  return { fenced, prose };
}

function spansOf(line: string): string[] {
  return [...line.matchAll(CODE_SPAN)].map((match) => match[1] ?? "");
}

function tokens(span: string): string[] {
  const found: string[] = [];
  let current = "";
  let quote: string | null = null;
  for (const char of span) {
    if (quote !== null) {
      current += char;
      if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      current += char;
      continue;
    }
    if (/\s/.test(char)) {
      if (current.length > 0) found.push(current);
      current = "";
      continue;
    }
    current += char;
  }
  if (current.length > 0) found.push(current);
  return found;
}

function flagsOf(command: CommandDescription | null, cli: CliDescription): Set<string> {
  const options = [...cli.options, ...(command?.options ?? [])];
  return new Set(options.flatMap((option) => [option.flag, ...(option.alias === undefined ? [] : [option.alias])]));
}

function commandDrift(span: string, vocabulary: Vocabulary): Drift[] {
  const words = tokens(span.replace(/^\$\s+/, "")).slice(1);
  const [name, child] = words;
  if (name === undefined || name.startsWith("-") || PLACEHOLDER.test(name)) return [];
  const command = vocabulary.cli.commands.find((candidate) => candidate.name === name);
  if (command === undefined) return [{ kind: "command", name, where: span }];
  const sub = command.commands.find((candidate) => candidate.name === child);
  const unknownChild =
    sub === undefined && command.commands.length > 0 && child !== undefined && WORD.test(child) ? child : null;
  if (unknownChild !== null) return [{ kind: "command", name: `${name} ${unknownChild}`, where: span }];
  const known = flagsOf(sub ?? command, vocabulary.cli);
  return words
    .filter((word) => word.startsWith("-"))
    .map((word) => word.split("=")[0] ?? word)
    .filter((flag) => !known.has(flag))
    .map((flag) => ({ kind: "flag" as const, name: flag, where: span }));
}

function standaloneFlagDrift(span: string, vocabulary: Vocabulary): Drift[] {
  const flag = (tokens(span)[0] ?? "").split("=")[0] ?? "";
  if (!flag.startsWith("--")) return [];
  const everywhere = new Set(
    [vocabulary.cli, ...walk(vocabulary.cli.commands)].flatMap((node) =>
      node.options.flatMap((option) => [option.flag, ...(option.alias === undefined ? [] : [option.alias])]),
    ),
  );
  return everywhere.has(flag) ? [] : [{ kind: "flag", name: flag, where: span }];
}

function walk(commands: readonly CommandDescription[]): CommandDescription[] {
  return commands.flatMap((command) => [command, ...walk(command.commands)]);
}

function toolDrift(text: string, vocabulary: Vocabulary): Drift[] {
  const mentioned = [...new Set(text.match(TOOL) ?? [])];
  return mentioned
    .filter((name) => !vocabulary.tools.includes(name))
    .map((name) => ({ kind: "tool" as const, name, where: name }));
}

function tables(lines: readonly string[]): { header: string[]; rows: string[][] }[] {
  const found: { header: string[]; rows: string[][] }[] = [];
  let current: { header: string[]; rows: string[][] } | null = null;
  for (const line of lines) {
    const row = TABLE_ROW.exec(line)?.[1];
    if (row === undefined) {
      current = null;
      continue;
    }
    const cells = row.split("|").map((cell) => cell.trim());
    if (current === null) {
      current = { header: cells, rows: [] };
      found.push(current);
      continue;
    }
    if (TABLE_RULE.test(row)) continue;
    current.rows.push(cells);
  }
  return found;
}

function columnSpans(lines: readonly string[], header: RegExp): { name: string; where: string }[] {
  return tables(lines).flatMap((table) => {
    const index = table.header.findIndex((cell) => header.test(cell));
    if (index < 0) return [];
    return table.rows.flatMap((cells) =>
      spansOf(cells[index] ?? "").map((name) => ({ name, where: cells.join(" | ") })),
    );
  });
}

function packDrift(lines: readonly string[], spans: readonly string[], vocabulary: Vocabulary): Drift[] {
  const named = [
    ...spans.flatMap((span) => flagValues(span, "--pack")),
    ...lines.flatMap((line) => [...line.matchAll(PACK_FIELD)].map((match) => match[1] ?? "")),
    ...columnSpans(lines, /^pack/i).map(({ name }) => name),
    ...lines.flatMap((line) => [...line.matchAll(PACK_LIST)].flatMap((match) => spansOf(match[1] ?? ""))),
  ];
  return [...new Set(named)]
    .filter((name) => !vocabulary.packs.includes(name))
    .map((name) => ({ kind: "pack" as const, name, where: name }));
}

function flagValues(span: string, flag: string): string[] {
  const words = tokens(span);
  return words.flatMap((word, index) => {
    if (word === flag) return [words[index + 1] ?? ""].filter((value) => WORD.test(value));
    return word.startsWith(`${flag}=`) ? [word.slice(flag.length + 1)] : [];
  });
}

function gateDrift(lines: readonly string[], vocabulary: Vocabulary): Drift[] {
  const named = [
    ...columnSpans(lines, /^gate$/i).map(({ name }) => name),
    ...lines.flatMap((line) => [...line.matchAll(GATE_MENTION)].map((match) => match[1] ?? "")),
    ...lines.flatMap((line) => [...line.matchAll(KIND_FIELD)].map((match) => match[1] ?? "")),
  ];
  return [...new Set(named)]
    .filter((name) => !vocabulary.gates.includes(name))
    .map((name) => ({ kind: "gate" as const, name, where: name }));
}

function kindDrift(spans: readonly string[], vocabulary: Vocabulary): Drift[] {
  const named = spans.flatMap((span) => flagValues(span, "--kind"));
  return [...new Set(named)]
    .filter((name) => !vocabulary.kinds.includes(name))
    .map((name) => ({ kind: "kind" as const, name, where: name }));
}
