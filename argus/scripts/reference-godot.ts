import { answered, optionFields, selectionFields } from "./reference-formats";
import { inputFile, loadSource, type Query } from "./reference-kit";

type Source = [path: string, text: string];
type Target = Record<string, unknown> & { id: string; path: string; group: string };
type File = { adapterId: string; path: string; targets: Target[] };
type Options = Parameters<typeof optionFields>[0];
type Given = { sources: Source[]; context: string[]; configuration: string };
type ScriptProject = Given & { options: Options[]; literals: string[] };
type RuntimeProject = Given & { names: string[]; nodes: string[]; budget: number };
type TranslationProject = Given & { budgets: number[] };
type Usage = {
  target: Target;
  evidence(): { source: string; strings: ReadonlySet<string>; related: { path: string; source: string }[] };
};

const SCRIPT = "gdscript";
const PROJECT_FILE = "project.godot";
const SAME = "=";

async function projectOf({ sources, context, configuration }: Given) {
  const { createAnalysis } = await loadSource("composition/analysis.ts");
  const analysis = createAnalysis();
  const files = new Map<string, File>();
  for (const [path, text] of sources)
    files.set(path, await analysis.parse(path, text).catch(() => analysis.parseText(path, text)));
  const targets = [...files.values()].filter(({ path }) => !context.includes(path)).flatMap((file) => file.targets);
  return { files, targets, analysis, configuration: new Map([[PROJECT_FILE, configuration]]) };
}

const usageFields = (usage: Usage) => {
  const { source, strings, related } = usage.evidence();
  return [usage.target.id, source, [...strings], related.map((entry) => [entry.path, entry.source])];
};

function changedFields(selections: readonly (readonly unknown[] | undefined)[], scopes: unknown[]): unknown[] {
  let former: string[] = [];
  return selections.map((selection) => {
    const fields = selection?.map((field) => JSON.stringify(field)) ?? [];
    const changed = selection?.map((field, index) => (fields[index] === former[index] ? SAME : field)) ?? null;
    former = fields;
    if (!changed) return null;
    const scope = changed.pop();
    const known = scopes.indexOf(scope);
    if (known < 0) scopes.push(scope);
    return [...changed, known < 0 ? scope : known];
  });
}

async function eachProject<T extends Given>(run: (given: T) => Promise<unknown[]>): Promise<string> {
  const lines: string[] = [];
  for (const given of inputFile(0) as T[]) {
    const answers: unknown[] = [];
    const failed = await answered(async () => {
      answers.push(...(await run(given)));
      return "";
    });
    if (answers.length === 0) lines.push(failed);
    for (const answer of answers) lines.push(await answered(async () => answer ?? null));
  }
  return lines.join("\n");
}

async function sinkOf(budget: number) {
  const { SupportingContext } = await loadSource("contexts/SupportingContext.ts");
  return new SupportingContext(budget);
}

export const godotQueries: Record<string, Query> = {
  "script-projects": () => {
    const scopes: unknown[] = [SAME];
    return eachProject<ScriptProject>(async (given) => {
      const project = await projectOf(given);
      const scripts = [...project.files.values()].filter((file) => file.adapterId === SCRIPT);
      if (scripts.length === 0) return ["no scripts"];
      const { references, literalUsages, declarations } = project.analysis.context(project, scripts[0]?.path ?? "");
      return [
        ...scripts.flatMap((file) =>
          file.targets.flatMap((target) => [
            changedFields(
              given.options.map((option) => selectionFields(references.select(target, optionFields(option)))),
              scopes,
            ),
            references.usages(target).map((caller: Target) => `${caller.id}@${caller.line}`),
          ]),
        ),
        ...given.sources.map(([path]) => declarations(path) ?? null),
        ...given.literals.map((literal) => literalUsages(literal).map(usageFields)),
      ];
    });
  },
  "godot-runtimes": () =>
    eachProject<RuntimeProject>(async (given) => {
      const project = await projectOf(given);
      const { GodotRuntime } = await loadSource("frameworks/godot/GodotRuntime.ts");
      const runtime = new GodotRuntime(project);
      const evidence: unknown[] = [];
      for (const [path] of given.sources) {
        const sink = await sinkOf(given.budget);
        project.analysis.frameworkEvidence(project, { path }, sink);
        evidence.push([[...sink.related], sink.notes]);
      }
      return [
        given.names.map((name) => runtime.singleton(name)?.reference ?? null),
        given.sources.map(([path]) => runtime.resource(`res://${path}`)?.script ?? null),
        ...given.sources.map(([path]) => given.nodes.map((node) => runtime.node(path, node)?.reference ?? null)),
        ...evidence,
      ];
    }),
  "translation-projects": () =>
    eachProject<TranslationProject>(async (given) => {
      const project = await projectOf(given);
      const answers: unknown[] = [];
      for (const target of project.targets) {
        if (target.group !== "translations") continue;
        for (const budget of given.budgets) {
          const sink = await sinkOf(budget);
          project.analysis.contribute(project, target, sink);
          answers.push([target.id, [...sink.related], sink.notes]);
        }
      }
      return answers;
    }),
};
