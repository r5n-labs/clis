import { failure, inputFile, loadSource, plain, type Query } from "./reference-kit";

type Source = [path: string, text: string];
type Target = Record<string, unknown> & { translation?: { id: string; context: string } };
type File = Record<string, unknown> & { targets: Target[] };

const TARGET_FIELDS = [
  "id",
  "group",
  "path",
  "owner",
  "name",
  "line",
  "endLine",
  "source",
  "comments",
  "leadingComments",
  "declarations",
  "references",
  "calls",
  "documentation",
  "strings",
];
const FILE_FIELDS = ["adapterId", "language", "path", "source", "references"];

const ENGINE_ERROR = /undefined is not an object \(evaluating '[^']*'\)/;

const chosen = (value: Record<string, unknown>, fields: readonly string[]) =>
  Object.fromEntries(fields.map((field) => [field, value[field]]));

export const targetFields = (target: Target) => ({
  ...chosen(target, TARGET_FIELDS),
  translation: target.translation && [target.translation.id, target.translation.context],
});

export const fileFields = (file: File) => ({ ...chosen(file, FILE_FIELDS), targets: file.targets.map(targetFields) });

const written = (value: unknown) =>
  plain(JSON.stringify(value, (_, held) => (typeof held === "string" ? held.toWellFormed() : held)));

export async function answered(run: () => Promise<unknown>): Promise<string> {
  try {
    return written(await run());
  } catch (error) {
    return written(JSON.parse(failure(error)));
  }
}

export async function eachSource(run: (path: string, text: string) => Promise<unknown>): Promise<string> {
  const lines: string[] = [];
  for (const [path, text] of inputFile(0) as Source[]) lines.push(await answered(() => run(path, text)));
  return lines.join("\n");
}

type Selection = {
  source: string;
  related: ReadonlyMap<string, string>;
  unresolved?: { path: string; expressions: string[] }[];
  scope?: string;
};
type Options = [depth: number | null, fixtures: boolean, sourceBytes: number | null];
type ResourceCase = {
  sources: Source[];
  context: string[];
  declarations: Source[];
  options: Options[];
  literals: string[];
};
type ResourceValue = { text: string; string?: string; reference?: { kind: string; id: string } };
type ResourceSection = {
  kind: string;
  header: string;
  body: string;
  attributes: ReadonlyMap<string, ResourceValue>;
  properties: ReadonlyMap<string, ResourceValue>;
  strings: string[];
  references: { kind: string; id: string }[];
};

const referenceFields = ({ kind, id }: { kind: string; id: string }) => [kind, id];
const valueFields = ([name, { text, string, reference }]: [string, ResourceValue]) => [
  name,
  text,
  string ?? null,
  reference ? referenceFields(reference) : null,
];
const sectionFields = (section: ResourceSection) => [
  section.kind,
  section.header,
  section.body,
  [...section.attributes].map(valueFields),
  [...section.properties].map(valueFields),
  section.strings,
  section.references.map(referenceFields),
];

export const optionFields = ([depth, fixtures, sourceBytes]: Options) => ({
  depth: depth ?? undefined,
  fixtures,
  sourceBytes: sourceBytes ?? undefined,
});

export const selectionFields = (selection: Selection | undefined) =>
  selection && [
    selection.source,
    [...selection.related],
    selection.unresolved?.map(({ path, expressions }) => [path, expressions]) ?? null,
    selection.scope ?? null,
  ];

async function resourceCase({ sources, context, declarations, options, literals }: ResourceCase): Promise<string[]> {
  const { GodotResourceAdapter } = await loadSource("formats/godot-resource/GodotResourceAdapter.ts");
  const { TextAdapter } = await loadSource("formats/TextAdapter.ts");
  const schemas = new Map(declarations);
  const files = new Map<string, File>();
  for (const [path, text] of sources) {
    const adapter = new GodotResourceAdapter().supports(path) ? new GodotResourceAdapter() : new TextAdapter();
    files.set(path, await adapter.parse(path, text));
  }
  const project = {
    files,
    targets: [...files.values()]
      .filter(({ path }) => !context.includes(path as string))
      .flatMap((file) => file.targets),
    analysis: { context: () => ({ declarations: (path: string) => schemas.get(path) }) },
  };
  const capabilities = new GodotResourceAdapter().createContext(project);
  const selected = [...files.values()].flatMap((file) =>
    file.targets.flatMap((target) =>
      options.map((given) => written(selectionFields(capabilities.references.select(target, optionFields(given))))),
    ),
  );
  const used = literals.map((literal) =>
    written(
      capabilities.literalUsages(literal).map((usage: { target: Target; evidence(): Record<string, unknown> }) => {
        const { source, strings, related } = usage.evidence() as {
          source: string;
          strings: ReadonlySet<string>;
          related: { path: string; source: string }[];
        };
        return [usage.target.id, source, [...strings], related.map((entry) => [entry.path, entry.source])];
      }),
    ),
  );
  return [...selected, ...used];
}

export const formatQueries: Record<string, Query> = {
  "text-files": async () => {
    const { TextAdapter } = await loadSource("formats/TextAdapter.ts");
    return eachSource(async (path, text) => fileFields(await new TextAdapter().parse(path, text)));
  },
  "resource-files": async () => {
    const { GodotResourceAdapter } = await loadSource("formats/godot-resource/GodotResourceAdapter.ts");
    const { resourceSections } = await loadSource("formats/godot-resource/parser.ts");
    return eachSource(async (path, text) => {
      const file = await new GodotResourceAdapter().parse(path, text);
      return [fileFields(file), resourceSections(file).map(sectionFields)];
    });
  },
  "resource-projects": async () => {
    const lines: string[] = [];
    for (const given of inputFile(0) as ResourceCase[]) lines.push(...(await resourceCase(given)));
    return lines.join("\n");
  },
  "gettext-files": async () => {
    const { GettextAdapter } = await loadSource("formats/gettext/GettextAdapter.ts");
    const lines = await eachSource(async (path, text) => fileFields(await new GettextAdapter().parse(path, text)));
    return lines.replaceAll(new RegExp(ENGINE_ERROR, "g"), "<engine error>");
  },
};
