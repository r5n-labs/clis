import fs from "node:fs";
import { dirname, join } from "node:path";
import { inputFile, loadSource, plain, type Query } from "./reference-kit";
import { filesUnder } from "./reference-store";

export type Step = [name: string, ...args: never[]];
export type Act = (...args: never[]) => unknown;
type Text = [text: string, where: string];
type Refusal = Error & { _tag?: string; hint?: string };

const PIECE_MARK = "·";
const LAST_SETTING = "<core.checkStat=default>";
const FIXTURE_DATE = "2026-01-05T10:00:00Z";
const LOCAL = ".git/ari/local";
const GIT_LOG = "git.log";

const committable = (texts: Text[]) => texts.map(([text, where]) => ({ text, where }));

export function refusal(error: unknown): string {
  if (!(error instanceof Error)) throw error;
  const { _tag, hint, message } = error as Refusal;
  return `refused ${_tag ?? "Error"} ${JSON.stringify(message)} | ${JSON.stringify(hint ?? "")}`;
}

function commandsRun(): string[] {
  const log = join(process.cwd(), GIT_LOG);
  if (!fs.existsSync(log)) return [];
  const lines = fs.readFileSync(log, "utf8").trimEnd().split("\n");
  fs.rmSync(log);
  return lines.map((line) => `git${line.slice(line.indexOf(LAST_SETTING) + LAST_SETTING.length)}`);
}

export async function guardActs(root: string): Promise<Record<string, Act>> {
  const guard = await loadSource("services/privacy-guard.ts");
  const own = await loadSource("services/local-knowledge.ts");
  const { parseEntry } = await loadSource("domain/knowledge.ts");
  const local = join(root, LOCAL);
  const revision = (given: string | null) => given ?? undefined;
  const shownTier = ({ committed, entries, sources }: Record<string, never[]>) => ({
    committed,
    entries,
    sources: sources?.map(({ id, text }: { id: string; text: string }) => ({ id, text })),
  });
  const tier = () => guard.readLocalTier(root);
  return {
    activeTextBytes: () => own.activeTextBytes(own.listLocalKnowledge(local)),
    changedAriFileProblems: (base, changed, except) => guard.changedAriFileProblems(root, base, changed, except),
    committableFileMessages: async (path, text) => guard.committableFileMessages(path, text, await tier()),
    committableMessages: async (texts) => guard.committableMessages(committable(texts), await tier()),
    committedRedaction: async (given, texts: string[]) => {
      const redact = await guard.committedRedaction(root, revision(given));
      return texts.map((text) => redact(text));
    },
    committedTexts: (given) => guard.committedTexts(root, given),
    entryTexts: (text, scope, where, scopeWhere) =>
      guard
        .entryTexts({ scope, text }, where, scopeWhere)
        .map((one: { text: string; where: string }) => [one.text, one.where]),
    exemptionRevision: () => guard.exemptionRevision(root),
    fileCopyMessages: async (path, text) => guard.fileCopyMessages(path, text, await tier()),
    keptCopyMessages: async (texts, kept: Text[]) => {
      const sources = kept.map(([id, text]) => ({ id, text }));
      return guard.keptCopyMessages(committable(texts), guard.keptIndex(sources, await tier()));
    },
    link: (target, path) => fs.symlinkSync(target, join(root, path)),
    listLocalKnowledge: () => own.listLocalKnowledge(local),
    localCopyMessages: async (texts) => guard.localCopyMessages(committable(texts), await tier()),
    localDirectory: () => own.localDirectory(root),
    localFixHint: (path) => own.localFixHint(path),
    localIdFor: (text, taken: string[]) => {
      const known = new Set(taken);
      return [own.localIdFor(text, known), own.localIdFor(text, known), known.size];
    },
    localIds: () => own.localIds(local),
    localPath: (id) => own.localPath(local, id),
    localTierWith: async (strict) => {
      const committed = await guard.committedTexts(root, "HEAD");
      return shownTier(guard.localTierWith(local, committed, strict));
    },
    privateDataProblems: (texts) => guard.privateDataProblems(committable(texts)),
    put: (path, text) => {
      fs.mkdirSync(dirname(join(root, path)), { recursive: true });
      fs.writeFileSync(join(root, path), text);
    },
    readLocalEntry: (id) => own.readLocalEntry(local, id),
    readLocalKnowledgeLeniently: () => own.readLocalKnowledgeLeniently(local),
    readLocalTier: async (given) => shownTier(await guard.readLocalTier(root, revision(given))),
    remove: (path) => fs.rmSync(join(root, path), { force: true, recursive: true }),
    requireCommittable: (texts, given) => guard.requireCommittable(root, committable(texts), revision(given)),
    requireLocalBudget: (texts, most) => own.requireLocalBudget(own.listLocalKnowledge(local), texts, most),
    rewriteLocalEntry: (id, text) => own.rewriteLocalEntry(local, { ...parseEntry("x", text), id }),
    sh: (script) => {
      const env = { ...process.env, GIT_AUTHOR_DATE: FIXTURE_DATE, GIT_COMMITTER_DATE: FIXTURE_DATE };
      const ran = Bun.spawnSync(["sh", "-euc", script], { cwd: root, env, stderr: "inherit" });
      if (ran.exitCode !== 0) throw new Error(`The step failed: ${script}`);
      commandsRun();
    },
    withCommittable: async (texts, given, path) => {
      const write = await guard.withCommittable(root, committable(texts), revision(given));
      return write(() => {
        fs.writeFileSync(join(root, path), "written");
        return path;
      });
    },
    withheldText: async (text) => guard.withheldText(text, await tier()),
    withLocks: () => own.withImportLock(local, () => own.withLocalLock(local, () => filesUnder(local, "locks").length)),
    writeLocalEntry: (id, text) => own.writeLocalEntry(local, { ...parseEntry("x", text), id }),
  };
}

export async function takeStep(step: Step, known: Record<string, Act>, lines: string[]): Promise<void> {
  const { stableStringify } = await loadSource("domain/json.ts");
  const [name, ...args] = JSON.parse(JSON.stringify(step).replaceAll(PIECE_MARK, "")) as Step;
  const act = known[name];
  if (!act) throw new Error(`No step ${name}`);
  lines.push(JSON.stringify(step));
  try {
    const value = await act(...args);
    lines.push(value === undefined ? "ok nothing" : `ok ${JSON.stringify(JSON.parse(stableStringify(value)))}`);
  } catch (error) {
    lines.push(refusal(error));
  }
  lines.push(...commandsRun());
}

export const guardQueries: Record<string, Query> = {
  guard: async () => {
    const root = join(process.cwd(), "typescript");
    const known = await guardActs(root);
    const lines: string[] = [];
    process.stderr.write = (text: string | Uint8Array) => lines.push(`stderr ${JSON.stringify(String(text))}`) > 0;
    for (const step of JSON.parse(inputFile(0)) as Step[]) await takeStep(step, known, lines);
    const left = fs.existsSync(join(root, LOCAL)) ? filesUnder(root, LOCAL) : [];
    return plain([...lines, ...left].join("\n")).replaceAll("<dir>/typescript", "<root>");
  },
};
