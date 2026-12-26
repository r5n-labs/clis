import { failure, inputFile, loadSource, plain, type Query } from "./reference-kit";

type Entry = Record<string, unknown> & { id: string; group: string };
type Detail = "contexts" | "targets" | "project";
type Case = { title: string; config: string; base: string | null; bytes: number; detail: Detail; every: number };
type Asked = { target: Entry; question: Entry; expanded: boolean };

const EXPANSIONS = [false, true];
const LONGEST_SHOWN_CONTEXT = 1500;

async function scanned(entry: Case) {
  const { createAnalysis } = await loadSource("composition/analysis.ts");
  const { collectChanges } = await loadSource("contexts/ChangeContextBuilder.ts");
  const { loadConfig } = await loadSource("config/loader.ts");
  const { ProjectScanner } = await loadSource("services/ProjectScanner.ts");
  const loaded = loadConfig(entry.config);
  const project = await new ProjectScanner(createAnalysis()).scan(loaded, entry.base ?? undefined);
  const changes: Entry[] = entry.base ? await collectChanges(loaded, project) : [];
  return { loaded, project, changes };
}

async function sections(run: (entry: Case) => Promise<string[]>): Promise<string> {
  const out: string[] = [];
  for (const entry of inputFile(0) as Case[]) {
    out.push(`## ${entry.title}`);
    try {
      out.push(...(await run(entry)));
    } catch (error) {
      out.push(failure(error));
    }
  }
  return plain(out.join("\n"));
}

function files(project: { files: Map<string, Entry>; fileModes: Map<string, string> }): string[] {
  return [...project.files].map(([path, file]) =>
    JSON.stringify([path, file.adapterId, file.language, project.fileModes.get(path)]),
  );
}

export const contextQueries: Record<string, Query> = {
  scans: () =>
    sections(async (entry) => {
      const { project, changes } = await scanned(entry);
      const before = changes[0] && (changes[0].changeContext as { before: Parameters<typeof files>[0] }).before;
      const lines = [...files(project), JSON.stringify(project.targets.map((target: Entry) => target.id))];
      lines.push(JSON.stringify([project.skipped ?? [], project.notes ?? []]));
      if (before) lines.push("base", ...files(before), JSON.stringify((before as { notes?: string[] }).notes ?? []));
      return [...lines, ...changes.map(({ changeContext: _versions, ...target }) => JSON.stringify(target))];
    }),
  contexts: async () => {
    const { ContextBuilder } = await loadSource("contexts/ContextBuilder.ts");
    const { checksum } = await loadSource("storage/fingerprints.ts");
    const digest = (lines: string[]) => `${lines.length} ${checksum(lines.join("\n"))}`;
    return sections(async (entry) => {
      const { loaded, project, changes } = await scanned(entry);
      const builder = new ContextBuilder(project, entry.bytes);
      const places = new Map<string, number>();
      const shown = ({ target, question, expanded }: Asked): string => {
        try {
          const text = JSON.stringify(builder.build(target, question, expanded));
          if (entry.detail !== "contexts") return text;
          if (Buffer.byteLength(text) > LONGEST_SHOWN_CONTEXT) return digest([text]);
          const place = places.get(text);
          places.set(text, place ?? places.size);
          return place === undefined ? text : `context ${place}`;
        } catch (error) {
          return failure(error);
        }
      };
      const targets = [...project.targets, ...changes].filter((_, index) => index % entry.every === 0);
      const lines = targets.flatMap((target: Entry) => {
        const own = loaded.config.questions[target.group].flatMap((question: Entry) =>
          EXPANSIONS.map(
            (expanded) =>
              `${target.id} ${question.id}${expanded ? " +" : ""}: ${shown({ target, question, expanded })}`,
          ),
        );
        return entry.detail === "contexts" ? own : [`${target.id} ${digest(own)}`];
      });
      return entry.detail === "project" ? [digest(lines)] : lines;
    });
  },
};
