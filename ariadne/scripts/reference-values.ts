import { inputFile, inputLines, loadSource, outcome, type Query } from "./reference-kit";

type Reader = (value: unknown, path: string) => unknown;
type Asked = { path: string; reader: string; value?: string };

const KEYS = ["id", "max items", "kind"];
const NAMES = ["fast", "slow", "manual"];

const json = () => loadSource("domain/json.ts");
const ids = () => loadSource("domain/ids.ts");
const glob = () => loadSource("domain/glob.ts");

async function readers(): Promise<Record<string, Reader>> {
  const v = await loadSource("domain/validate.ts");
  return {
    boolean: v.readBoolean,
    "count from 0": v.readNonNegativeInteger,
    "count from 1": v.readPositiveInteger,
    enum: (value, path) => v.readEnum(NAMES, value, path),
    "file globs": v.readFileGlobList,
    globs: v.readGlobList,
    list: (value, path) => v.readList(value, path, (item: unknown, place: string) => [place, item]),
    map: (value, path) => v.readMap(value, path, (item: unknown, place: string, key: string) => [key, place, item]),
    "map of strings": (value, path) => v.readMap(value, path, v.readString),
    name: v.readName,
    "nullable string": v.readNullableString,
    number: v.readPositiveNumber,
    object: (value, path) => v.readObject(value, path, KEYS),
    optional: (value, path) => v.readOptional(value, "fallback", (given: unknown) => v.readString(given, path)),
    "optional yaml": (value, path) =>
      v.readOptionalYaml(value, "fallback", (given: unknown) => v.readString(given, path)),
    ratio: v.readRatio,
    required: (value, path) => v.readRequired(value, path, v.readString),
    string: v.readString,
    strings: v.readStringList,
    text: v.readNonEmptyString,
    "written globs": v.readWrittenGlobList,
  };
}

function parsed(text: string): string {
  try {
    return `ok ${JSON.stringify(JSON.parse(text))}`;
  } catch {
    return "refused";
  }
}

export const valueQueries: Record<string, Query> = {
  "glob-matches": async () => {
    const { matchesAny } = await glob();
    return inputLines(([pattern, paths]: [string, string[]]) =>
      paths.map((path) => (matchesAny(path, [pattern]) ? "1" : "0")).join(""),
    );
  },
  "glob-problems": async () => {
    const { fileGlobProblem, globProblem, shownGlob, writtenFileGlobProblem, writtenGlobProblem } = await glob();
    return inputLines((text: string) =>
      JSON.stringify([
        globProblem(text),
        fileGlobProblem(text),
        writtenGlobProblem(text),
        writtenFileGlobProblem(text),
        shownGlob(text),
      ]),
    );
  },
  "json-parsed": () => inputLines(parsed),
  "json-texts": async () => {
    const { stableLine, stableStringify } = await json();
    const { sha256Hex } = await loadSource("domain/hash.ts");
    return inputLines((text: string) => {
      const value = JSON.parse(text);
      return `${JSON.stringify(value)}\n${stableLine(value)}${stableStringify(value)}${sha256Hex(stableStringify(value))}`;
    });
  },
  slugs: async () => {
    const { slugify } = await ids();
    return inputLines(([text, words]: [string, number]) => slugify(text, words));
  },
  "unique-ids": async () => {
    const { uniqueId } = await ids();
    return inputLines(([base, existing]: [string, string[]]) => uniqueId(base, existing));
  },
  "value-readers": async () => {
    const known = await readers();
    const asked: Asked[] = JSON.parse(inputFile(0));
    return asked
      .map(({ path, reader, value }) =>
        outcome(() => {
          const read = known[reader];
          if (!read) throw new TypeError(`No reader ${reader}`);
          return read(value === undefined ? undefined : JSON.parse(value), path);
        }),
      )
      .join("\n");
  },
};
