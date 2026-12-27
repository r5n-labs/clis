import { join } from "node:path";

export type GeneratedParser = { digest: string; denseStates: number; path: string };

type Group = { kind: string; value: number; symbols: string[] };
type Section = { start: number; body: string; end: number };

export const GENERATED_PARSERS = "GENERATED";

const DENSE_TABLE = "static const uint16_t ts_parse_table[LARGE_STATE_COUNT][SYMBOL_COUNT] = {\n";
const SPARSE_TABLE = "static const uint16_t ts_small_parse_table[] = {\n";
const SPARSE_PLACES = "static const uint32_t ts_small_parse_table_map[] = {\n";
const SYMBOL_NUMBERS = "enum ts_symbol_identifiers {\n";
const TABLE_END = "};\n";
const DENSE_ROW_END = "  },\n";
const END_OF_INPUT = "ts_builtin_sym_end";
const LEAST_DENSE_STATES = 2;
const GROUP_HEAD_LENGTH = 2;
const FIELD_SEPARATOR = "  ";

const sectionOf = (source: string, opening: string): Section => {
  const start = source.indexOf(opening);
  if (start < 0) throw new Error(`The parser has no ${opening.trim()}`);
  const bodyStart = start + opening.length;
  const bodyEnd = source.indexOf(TABLE_END, bodyStart);
  if (bodyEnd < 0) throw new Error(`The parser does not end ${opening.trim()}`);
  return { start, body: source.slice(bodyStart, bodyEnd), end: bodyEnd + TABLE_END.length };
};

const countOf = (source: string, name: string) => {
  const found = new RegExp(`^#define ${name} (\\d+)$`, "m").exec(source);
  if (found === null) throw new Error(`The parser does not define ${name}`);
  return Number(found[1]);
};

const tablesOf = (source: string) => {
  const dense = sectionOf(source, DENSE_TABLE);
  const sparse = sectionOf(source, SPARSE_TABLE);
  const places = sectionOf(source, SPARSE_PLACES);
  if (dense.end > sparse.start || sparse.end > places.start)
    throw new Error("The parser has its tables in another order");
  const denseStates = countOf(source, "LARGE_STATE_COUNT");
  const rows = dense.body.split(/^ {2}\[STATE\(\d+\)\] = \{\n/m).slice(1);
  if (rows.length !== denseStates) throw new Error(`The parser has ${rows.length} dense rows, not ${denseStates}`);
  const starts = [...places.body.matchAll(/^ {2}\[SMALL_STATE\(\d+\)\] = (\d+),$/gm)].map(([, at]) => Number(at));
  const sparseStates = countOf(source, "STATE_COUNT") - denseStates;
  if (starts.length !== sparseStates)
    throw new Error(`The parser places ${starts.length} sparse rows, not ${sparseStates}`);
  return { dense, sparse, places, denseStates, rows, starts };
};

const withTables = (
  source: string,
  { dense, sparse, places }: ReturnType<typeof tablesOf>,
  next: { rows: string[]; sparse: string; starts: number[] },
) => {
  const states = next.rows.length;
  return [
    source.slice(0, dense.start).replace(/^#define LARGE_STATE_COUNT \d+$/m, `#define LARGE_STATE_COUNT ${states}`),
    DENSE_TABLE,
    ...next.rows.map((row, state) => `  [STATE(${state})] = {\n${row}`),
    TABLE_END,
    source.slice(dense.end, sparse.start),
    SPARSE_TABLE,
    next.sparse,
    TABLE_END,
    source.slice(sparse.end, places.start),
    SPARSE_PLACES,
    ...next.starts.map((at, index) => `  [SMALL_STATE(${index + states})] = ${at},\n`),
    TABLE_END,
    source.slice(places.end),
  ].join("");
};

const shifted = (rows: string, by: number) =>
  rows.replace(/^ {2}\[(\d+)\] = /gm, (_, at: string) => `  [${Number(at) + by}] = `);

const groupsOfDenseRow = (row: string): Group[] => {
  const groups = new Map<string, Group>();
  for (const line of row.slice(0, -DENSE_ROW_END.length).split("\n").slice(0, -1)) {
    const entry = /^ {4}\[(\w+)\] = ((ACTIONS|STATE)\((\d+)\)),$/.exec(line);
    if (entry === null) throw new Error(`The parser has a dense entry of another form: ${line}`);
    const [, symbol = "", key = "", kind = "", value = ""] = entry;
    const group = groups.get(key) ?? { kind, value: Number(value), symbols: [] };
    group.symbols.push(symbol);
    groups.set(key, group);
  }
  return [...groups.values()].sort(
    (a, b) => a.symbols.length - b.symbols.length || a.kind.localeCompare(b.kind) || a.value - b.value,
  );
};

const lengthOf = (groups: Group[]) =>
  groups.reduce((length, { symbols }) => length + GROUP_HEAD_LENGTH + symbols.length, 1);

const sparseRow = (groups: Group[], at: number) =>
  [
    `  [${at}] = ${groups.length},\n`,
    ...groups.map(
      ({ kind, value, symbols }) =>
        `    ${kind}(${value}), ${symbols.length},\n${symbols.map((symbol) => `      ${symbol},\n`).join("")}`,
    ),
  ].join("");

const groupsOfSparseRow = (row: string): Group[] => {
  const [, ...lines] = row.split("\n").slice(0, -1);
  const groups: Group[] = [];
  for (const line of lines) {
    const head = /^ {4}(ACTIONS|STATE)\((\d+)\), \d+,$/.exec(line);
    if (head !== null) {
      groups.push({ kind: head[1] ?? "", value: Number(head[2]), symbols: [] });
      continue;
    }
    const symbol = /^ {6}(\w+),$/.exec(line)?.[1];
    const group = groups.at(-1);
    if (symbol === undefined || group === undefined)
      throw new Error(`The parser has a sparse entry of another form: ${line}`);
    group.symbols.push(symbol);
  }
  if (sparseRow(groups, 0) !== shifted(row, -Number(/\d+/.exec(row)?.[0])))
    throw new Error("A sparse row miscounts its entries");
  return groups;
};

const denseOrder = (source: string) => {
  const tokens = countOf(source, "TOKEN_COUNT");
  const symbols = countOf(source, "SYMBOL_COUNT");
  const order = new Map([[END_OF_INPUT, 0]]);
  for (const [, name = "", number] of sectionOf(source, SYMBOL_NUMBERS).body.matchAll(/^ {2}(\w+) = (\d+),$/gm)) {
    order.set(name, Number(number));
  }
  return (symbol: string) => {
    const number = order.get(symbol);
    if (number === undefined) throw new Error(`The parser has no symbol ${symbol}`);
    return number < tokens ? number + symbols : number;
  };
};

const denseRow = (groups: Group[], orderOf: (symbol: string) => number) => {
  const entries = groups.flatMap(({ kind, value, symbols }) =>
    symbols.map((symbol) => ({ order: orderOf(symbol), text: `    [${symbol}] = ${kind}(${value}),\n` })),
  );
  return entries
    .sort((a, b) => a.order - b.order)
    .map(({ text }) => text)
    .concat(DENSE_ROW_END)
    .join("");
};

export const toSparse = (source: string) => {
  const tables = tablesOf(source);
  const moved: string[] = [];
  const starts: number[] = [];
  let length = 0;
  for (const row of tables.rows.slice(LEAST_DENSE_STATES)) {
    const groups = groupsOfDenseRow(row);
    starts.push(length);
    moved.push(sparseRow(groups, length));
    length += lengthOf(groups);
  }
  return withTables(source, tables, {
    rows: tables.rows.slice(0, LEAST_DENSE_STATES),
    sparse: moved.concat(shifted(tables.sparse.body, length)).join(""),
    starts: starts.concat(tables.starts.map((at) => at + length)),
  });
};

export const toDense = (source: string, denseStates: number) => {
  const tables = tablesOf(source);
  const orderOf = denseOrder(source);
  const rows = tables.sparse.body.split(/^(?= {2}\[)/m);
  if (rows.length !== tables.starts.length) throw new Error("The parser shares sparse rows between states");
  const moved = rows.slice(0, denseStates - tables.denseStates).map(groupsOfSparseRow);
  const base = moved.reduce((length, groups) => length + lengthOf(groups), 0);
  return withTables(source, tables, {
    rows: tables.rows.concat(moved.map((groups) => denseRow(groups, orderOf))),
    sparse: shifted(rows.slice(moved.length).join(""), -base),
    starts: tables.starts.slice(moved.length).map((at) => at - base),
  });
};

export const digestOf = (text: string) => new Bun.CryptoHasher("sha256").update(text).digest("hex");

export const generatedParsers = (list: string): GeneratedParser[] =>
  list
    .trimEnd()
    .split("\n")
    .map((line) => {
      const [digest = "", denseStates = "", path = ""] = line.split(FIELD_SEPARATOR);
      return { digest, denseStates: Number(denseStates), path };
    });

const convert = async (root: string, path: string) => {
  const file = join(root, path);
  const generated = await Bun.file(file).text();
  const denseStates = countOf(generated, "LARGE_STATE_COUNT");
  const sparse = toSparse(generated);
  if (toDense(sparse, denseStates) !== generated) throw new Error(`${path} cannot be restored from its sparse tables`);
  await Bun.write(file, sparse);
  return [digestOf(generated), denseStates, path].join(FIELD_SEPARATOR);
};

if (import.meta.main) {
  const [root, ...paths] = process.argv.slice(2);
  if (root === undefined || paths.length === 0) throw new Error("usage: sparse-tables.ts <directory> <parser.c>...");
  const lines: string[] = [];
  for (const path of paths) lines.push(await convert(root, path));
  await Bun.write(join(root, GENERATED_PARSERS), `${lines.join("\n")}\n`);
}
