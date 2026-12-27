import fs from "node:fs";
import { join } from "node:path";
import { type Act, guardActs, type Step, takeStep } from "./reference-guard";
import { inputFile, loadSource, plain, type Query } from "./reference-kit";
import { filesUnder, withoutReasons } from "./reference-store";

type Draft = { kind: string; scope: string[]; text: string };
type Asked = { all?: boolean; filter?: { paths: string[] } };
type Section = { items: number; text: string };
type Pack = { estimatedTokens: number; sections: Section[] };

const FIRST_TIME = "2026-01-05T10:00:00.000Z";
const STATE = ".git/ari";
const WATCHED = [".ari/knowledge", `${STATE}/sleep`, `${STATE}/local/knowledge`, `${STATE}/journal`];
const DIGEST_SHOWN = 8;
const LOGGED = { at: "x", id: "20260105T100000000Z", version: 1 };
const SystemDate = Date;

let present = SystemDate.parse(FIRST_TIME);

export class StandingDate extends SystemDate {
  constructor(...given: [value: string | number | Date] | []) {
    super(given[0] ?? present);
  }

  static override now(): number {
    return present;
  }
}

export function standAt(time: string): void {
  present = SystemDate.parse(time);
}

const pathOf = (line: string) => line.slice(0, line.indexOf(" "));

function watched(root: string, places: string[]): string[] {
  const holds = (path: string) => fs.statSync(join(root, path), { throwIfNoEntry: false })?.isDirectory() === true;
  return places.filter(holds).flatMap((path) => filesUnder(root, path));
}

function changes(before: string[], after: string[]): string[] {
  const [known, left] = [new Set(before), new Set(after.map(pathOf))];
  const gone = before.map(pathOf).filter((path) => !left.has(path));
  return [...gone.map((path) => `gone ${path}`), ...after.filter((line) => !known.has(line))];
}

export async function memoryActs(root: string): Promise<Record<string, Act>> {
  const { collectCauses } = await loadSource("../../core/src/util/error-causes.ts");
  const { buildContext } = await loadSource("services/context.ts");
  const knowledge = await loadSource("services/knowledge.ts");
  const { supersedeEntry } = await loadSource("services/knowledge-supersede.ts");
  const { entryTexts, withCommittable } = await loadSource("services/privacy-guard.ts");
  const planned = await loadSource("services/sleep-changes.ts");
  const ledger = await loadSource("services/sleep-ledger.ts");
  const store = await loadSource("services/store.ts");
  const { needsFiles } = await loadSource("domain/entry-filter.ts");
  const { sha256Hex } = await loadSource("domain/hash.ts");
  const { stableStringify } = await loadSource("domain/json.ts");
  const { parseEntry } = await loadSource("domain/knowledge.ts");
  const { withValidation } = await loadSource("domain/validate.ts");
  const [state, local] = [join(root, STATE), join(root, STATE, "local")];
  const parsed = (id: string, text: string) => ({ ...parseEntry("x", text), id });
  const options = async (asked: Asked) => ({
    ...asked,
    files: asked.filter && needsFiles(asked.filter) ? await knowledge.repositoryFiles(root) : [],
  });
  return {
    activeSources: () => knowledge.activeSources(root, state),
    activeSuccessor: (id) => knowledge.activeSuccessor(root, knowledge.requireEntry(root, id)),
    addGlobalNote: (input) => knowledge.addGlobalNote(root, input),
    addLocalNote: (input) => knowledge.addLocalNote(root, input),
    allocateId: (input, taken: string[]) => {
      const known = new Set(taken);
      return [knowledge.allocateId(input, known), knowledge.allocateId(input, known), known.size];
    },
    archiveKnowledge: (id, asked) => knowledge.archiveKnowledge(root, local, id, asked),
    at: (time: string) => {
      standAt(time);
    },
    budgetFor: knowledge.budgetFor,
    buildContext: async (asked) => {
      const pack: Pack = await buildContext(root, asked);
      return { ...pack, sections: pack.sections.map(({ text, ...rest }) => ({ ...rest, sha256: sha256Hex(text) })) };
    },
    carryOutCauses: (work: object, message, cause) => {
      try {
        ledger.carryOutLogged({ ...LOGGED, ...work }, () => {
          throw new Error(message, { cause: new Error(cause) });
        });
      } catch (error) {
        return collectCauses(error).map((found: Error) => found.message);
      }
    },
    carryOutLogged: (work: object, message) =>
      ledger.carryOutLogged({ ...LOGGED, ...work }, () => {
        if (message !== null) throw new Error(message);
      }),
    contextSweep: async (asked: object, from: number, to: number, step: number) => {
      const seen: string[] = [];
      for (let budget = from; budget <= to; budget += step) {
        const pack: Pack = await buildContext(root, { ...asked, budget, journal: false });
        const items = pack.sections.map((section) => section.items).join(",");
        const digest = sha256Hex(stableStringify(pack)).slice(0, DIGEST_SHOWN);
        seen.push(`${budget} ${pack.estimatedTokens} ${items} ${digest}`);
      }
      return seen;
    },
    createEntry: async (input: Draft, origin, budget) => {
      const guard = await withCommittable(root, entryTexts(input, "The entry", "The scope"));
      return knowledge.createEntry(root, state, input, origin, { budget, guard });
    },
    dateOf: knowledge.dateOf,
    isChangeable: (id) => knowledge.isChangeable({ id }),
    keptBytes: () => knowledge.keptBytes(store.listKnowledge(root)),
    listEntries: async (asked) => knowledge.listEntries(root, local, await options(asked)).entries,
    plannedCreations: (id, text, creation: object) =>
      planned.plannedCreations([{ entry: parsed(id, text), ...creation }]),
    protectedBytes: () => {
      const entries = store.listKnowledge(root);
      return [knowledge.protectedBytes(entries), knowledge.protectedDraftBytes(entries)];
    },
    pruneLedger: (keep) => ledger.pruneLedger(state, keep),
    readDraft: (raw: Draft, path, limit) =>
      withValidation("draft", "hint", () => knowledge.readDraft(raw, path, limit)),
    repositoryFiles: () => knowledge.repositoryFiles(root),
    requireAnyEntry: (id) => knowledge.requireAnyEntry(root, local, id),
    requireChangeableEntry: (id) => knowledge.requireChangeableEntry(root, id),
    retire: (id, text, reason) => {
      const retirements = [{ after: parsed(id, text), reason }];
      const archived = planned.plannedRetirements(root, retirements);
      planned.commitRetirements(root, retirements);
      return archived;
    },
    searchKnowledge: async (query, asked) =>
      knowledge.searchKnowledge(root, local, query, await options(asked)).matches,
    showKnowledge: (id) =>
      knowledge.showKnowledge(root, local, id, store.listTasks(root, store.readConfig(root)).tasks),
    splitGlobList: knowledge.splitGlobList,
    supersedeEntry: (id, input, force) => supersedeEntry(root, id, input, { force }),
    writeLedger: (at, work) => ledger.writeLedger(state, at, work).id,
  };
}

export type Named = (root: string) => [mark: string, text: string][];
type StepsQuery = {
  acts: (root: string) => Promise<Record<string, Act>>;
  named?: Named;
  places: string[];
  sorted?: boolean;
};

const SHOWN_BEFORE_COMMANDS = 2;

export function stepsQuery({ acts, named = () => [], places, sorted = false }: StepsQuery): Query {
  return async () => {
    globalThis.Date = StandingDate as DateConstructor;
    const root = join(process.cwd(), "typescript");
    const known = { ...(await guardActs(root)), ...(await memoryActs(root)), ...(await acts(root)) };
    const lines: string[] = [];
    let before = watched(root, places);
    const names = named(root);
    const given = names.reduce((text, [mark, value]) => text.replaceAll(mark, value), inputFile(0));
    for (const step of JSON.parse(given) as Step[]) {
      const told: string[] = [];
      await takeStep(step, known, told);
      const commands = told.splice(SHOWN_BEFORE_COMMANDS);
      const after = watched(root, places);
      lines.push(...told, ...(sorted ? commands.sort() : commands), ...changes(before, after));
      before = after;
    }
    const shown = withoutReasons(names.length === 0 ? plain(lines.join("\n")) : lines.join("\n"));
    if (names.length === 0) return shown.replaceAll("<dir>/typescript", "<root>");
    return names.reduce((text, [mark, value]) => text.replaceAll(value, mark), shown.replaceAll(root, "<root>"));
  };
}

export const memoryQueries: Record<string, Query> = { memory: stepsQuery({ acts: async () => ({}), places: WATCHED }) };
