import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Exit, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { compareStrings } from "../domain/compare";
import {
  addedFindings,
  type EchoToken,
  findLocal,
  type LocalEcho,
  type LocalFindings,
  type LocalIndex,
  type LocalSource,
  localIndex,
  redactFound,
  uniqueBy,
  uniqueIds,
} from "../domain/local-echo";
import { withoutLocalIds } from "../domain/quote";
import type { Redact } from "../domain/record";
import type { KnowledgeEntry } from "../domain/types";
import {
  listLocalKnowledge,
  localDirectory,
  localFixHint,
  readLocalKnowledgeLeniently,
  type UnreadableLocal,
  withLocalLock,
} from "./local-knowledge";
import { FATAL, readBlobs, runGit, SUCCESS, splitNul } from "./repo";
import { readActive, readRecord, stateDirectory } from "./store";

export type Committable = { text: string; where: string };
export type CommittedTexts = { paths: readonly string[]; texts: readonly string[] };
export type LocalTier = {
  entries: readonly KnowledgeEntry[];
  sources: readonly LocalSource[];
  committed: CommittedTexts;
  index: LocalIndex;
};
export type Withheld = { text: string; withheld: string[] };
export type EntryGuard = <T>(write: () => T) => T;
export type AriFileProblems = { files: number; problems: string[] };

type LocalCopy = { message: string; hint: string; withheld: string };
type CopyStyle = "write" | "file";

const LOCAL_COPY_REFUSED = "LocalCopyRefused";
const HEAD_REVISION = "HEAD";
const STAYS = "local entries stay in this clone";
const INSTRUCTION_FILES: readonly string[] = ["AGENTS.md", "CLAUDE.md"];
const KNOWLEDGE_DIRECTORY = ".ari/knowledge/";
const CHECKED_DIRECTORIES: readonly string[] = [".ari/designs/", KNOWLEDGE_DIRECTORY, ".ari/tasks/"];
const MARKDOWN = ".md";
const PATH_SEPARATOR = "/";
const LINE_END = "\n";
const TREE_FIELD_SEPARATOR = " ";
const TREE_PATH_SEPARATOR = "\t";
const BLOB = "blob";
const NO_COMMITTED: CommittedTexts = { paths: [], texts: [] };
const UNKNOWN_ID_HINT = "Leave the local id out, or keep the text in local knowledge with 'ari note --local'";
const TOKEN_DESCRIPTIONS: Readonly<Record<EchoToken, string>> = {
  email: "an e-mail address",
  host: "a host name",
  "ip-address": "an IP address",
  key: "a long key-like string",
  url: "a URL",
};
const warned = new Set<string>();

export async function committedTexts(root: string, revision: string): Promise<CommittedTexts> {
  return committedOf(await filesAt(root, revision, [KNOWLEDGE_DIRECTORY, ...INSTRUCTION_FILES]));
}

export async function exemptionRevision(root: string): Promise<string> {
  try {
    const active = readActive(await stateDirectory(root));
    return active === null ? HEAD_REVISION : (readRecord(root, active.task).base ?? HEAD_REVISION);
  } catch (error) {
    if (error instanceof Exit) return HEAD_REVISION;
    throw error;
  }
}

export function heldLocalTier(local: string, committed: CommittedTexts, strict = false): LocalTier {
  if (strict) {
    const entries = listLocalKnowledge(local);
    return tierOf(entries, entries, committed);
  }
  const { entries, unreadable } = readLocalKnowledgeLeniently(local);
  warnUnreadable(unreadable);
  return tierOf(entries, [...entries, ...unreadable], committed);
}

export function localTierWith(local: string, committed: CommittedTexts, strict = false): LocalTier {
  if (!existsSync(local)) return tierOf([], [], committed);
  return withLocalLock(local, () => heldLocalTier(local, committed, strict));
}

export async function readLocalTier(root: string, revision?: string): Promise<LocalTier> {
  const local = await localDirectory(root);
  if (!existsSync(local)) return tierOf([], [], NO_COMMITTED);
  return localTierWith(local, await committedTexts(root, revision ?? (await exemptionRevision(root))));
}

export function localCopyMessages(texts: readonly Committable[], tier: LocalTier): string[] {
  return localCopies(texts, tier).map((copy) => copy.message);
}

export function keptIndex(kept: readonly LocalSource[], tier: LocalTier): LocalIndex | null {
  return kept.length === 0 ? null : localIndex(kept, tier.committed.texts);
}

export function keptCopyMessages(texts: readonly Committable[], kept: LocalIndex | null): string[] {
  if (kept === null) return [];
  const messages = texts.flatMap(({ text, where }) => {
    const found = findLocal(text, kept);
    const ids = [...new Set([...found.echoes.map((echo) => echo.entry), ...found.copies])].sort(compareStrings);
    return ids.map((id) => `${where} repeats ${id}, which this proposal keeps local; ${STAYS}`);
  });
  return [...new Set(messages)];
}

export function entryTexts(
  draft: { text: string; scope: readonly string[] },
  where: string,
  scopeWhere: string,
): Committable[] {
  return [{ text: draft.text, where }, ...draft.scope.map((glob) => ({ text: glob, where: scopeWhere }))];
}

export async function requireNoLocalCopy(
  root: string,
  texts: readonly Committable[],
  revision?: string,
): Promise<void> {
  refuseLocalCopies(texts, await readLocalTier(root, revision));
}

export async function withNoLocalCopy(
  root: string,
  texts: readonly Committable[],
  revision?: string,
): Promise<EntryGuard> {
  const local = await localDirectory(root);
  const committed = await committedTexts(root, revision ?? (await exemptionRevision(root)));
  return (write) =>
    withLocalLock(local, () => {
      refuseLocalCopies(texts, heldLocalTier(local, committed));
      return write();
    });
}

export async function localRedaction(root: string, revision?: string): Promise<Redact> {
  const tier = await readLocalTier(root, revision);
  if (tier.sources.length === 0) return withoutLocalIds;
  return (text) => withoutLocalIds(redactFound(findLocal(text, tier.index)));
}

export function withheldText(text: string, tier: LocalTier): Withheld {
  const found = findLocal(text, tier.index);
  const withheld = copiesFound("", found, tier, "write").map((copy) => copy.withheld);
  return { text: withoutLocalIds(redactFound(found)), withheld: [...new Set(withheld)] };
}

export async function changedAriFileProblems(
  root: string,
  base: string,
  changed: readonly string[],
  except: readonly string[],
): Promise<AriFileProblems> {
  const checked = changed.filter((path) => checkedFile(path) && !except.includes(path) && existsSync(join(root, path)));
  if (checked.length === 0) return { files: 0, problems: [] };
  const local = await localDirectory(root);
  const tiered = existsSync(local);
  const files = await filesAt(root, base, tiered ? [KNOWLEDGE_DIRECTORY, ...INSTRUCTION_FILES, ...checked] : checked);
  const tier = tiered ? localTierWith(local, committedOf(files)) : tierOf([], [], NO_COMMITTED);
  const found = checked.map((path) =>
    addedCopyMessages(path, readFileSync(join(root, path), "utf8"), files.get(path) ?? null, tier),
  );
  return { files: found.filter((problems) => problems.length > 0).length, problems: found.flat() };
}

export function fileCopyMessages(path: string, text: string, tier: LocalTier): string[] {
  return localCopies([{ text, where: path }], tier, "file").map((copy) => copy.message);
}

function addedCopyMessages(path: string, text: string, before: string | null, tier: LocalTier): string[] {
  const own = tier.committed.paths.indexOf(path);
  const found = findLocal(text, tier.index, own);
  const added = before === null ? found : addedFindings(found, findLocal(before, tier.index, own));
  return [...new Set(copiesFound(path, added, tier, "file").map((copy) => copy.message))];
}

async function filesAt(root: string, revision: string, pathspecs: readonly string[]): Promise<Map<string, string>> {
  const listed = await runGit(root, ["ls-tree", "-r", "-z", revision, "--", ...new Set(pathspecs)], {
    allowedExitCodes: [SUCCESS, FATAL],
  });
  if (listed.exitCode !== SUCCESS) return new Map();
  const blobs = splitNul(listed.stdout).flatMap((line) => {
    const tab = line.indexOf(TREE_PATH_SEPARATOR);
    const [, type, object] = line.slice(0, tab).split(TREE_FIELD_SEPARATOR);
    return tab >= 0 && type === BLOB && object !== undefined ? [{ object, path: line.slice(tab + 1) }] : [];
  });
  const texts = await readBlobs(
    root,
    blobs.map((blob) => blob.object),
  );
  return new Map(blobs.map((blob, position) => [blob.path, texts[position] ?? ""]));
}

function committedOf(files: ReadonlyMap<string, string>): CommittedTexts {
  const paths = [...files.keys()].filter(exemptionSource).sort(compareStrings);
  return { paths, texts: paths.map((path) => files.get(path) ?? "") };
}

function tierOf(
  entries: readonly KnowledgeEntry[],
  sources: readonly LocalSource[],
  committed: CommittedTexts,
): LocalTier {
  return { committed, entries, index: localIndex(sources, sources.length === 0 ? [] : committed.texts), sources };
}

function warnUnreadable(unreadable: readonly UnreadableLocal[]): void {
  for (const { path, problem } of unreadable) {
    if (warned.has(path)) continue;
    warned.add(path);
    process.stderr.write(
      `warning: ${problem}; ari still keeps its text out of committed files. ${localFixHint(path)}${LINE_END}`,
    );
  }
}

function refuseLocalCopies(texts: readonly Committable[], tier: LocalTier): void {
  const first = localCopies(texts, tier)[0];
  if (first === undefined) return;
  throw new Exit(first.message, first.hint, FAILURE_EXIT_CODE, { tag: LOCAL_COPY_REFUSED });
}

function localCopies(texts: readonly Committable[], tier: LocalTier, style: CopyStyle = "write"): LocalCopy[] {
  const copies = texts.flatMap(({ text, where }) => copiesFound(where, findLocal(text, tier.index), tier, style));
  return uniqueBy(copies, (copy) => copy.message);
}

function copiesFound(where: string, found: LocalFindings, tier: LocalTier, style: CopyStyle): LocalCopy[] {
  const echoed = new Set(found.echoes.map((echo) => echo.entry));
  const whole = found.copies
    .filter((id) => !echoed.has(id))
    .map((id): LocalEcho => ({ entry: id, kind: "text", matches: [], token: null }));
  const echoes = [...found.echoes, ...whole].sort((left, right) => compareStrings(left.entry, right.entry));
  return [
    ...uniqueIds(found.cited).map((id) => citedCopy(where, id, tier.index.ids.has(id))),
    ...echoes.map((echo) => echoCopy(where, echo, style)),
  ];
}

function citedCopy(where: string, id: string, known: boolean): LocalCopy {
  const withheld = `the local id ${id}`;
  if (!known) {
    return {
      hint: UNKNOWN_ID_HINT,
      message: `${where} cites the local id ${id}; local ids stay in this clone`,
      withheld,
    };
  }
  return {
    hint: readHint(id),
    message: `${where} cites the local entry ${id}; ${STAYS}, so cite committed entries only`,
    withheld,
  };
}

function echoCopy(where: string, echo: LocalEcho, style: CopyStyle): LocalCopy {
  const what = echoDescription(echo, style);
  return {
    hint: readHint(echo.entry),
    message: `${where} repeats ${what}the local entry ${echo.entry}; ${STAYS}`,
    withheld: `${echoDescription(echo, "file")}the local entry ${echo.entry}`,
  };
}

function echoDescription(echo: LocalEcho, style: CopyStyle): string {
  switch (echo.kind) {
    case "text":
      return style === "file" ? "the text of " : "";
    case "words":
      return "words of ";
    case "token":
      return `${TOKEN_DESCRIPTIONS[echo.token ?? "key"]} from `;
  }
}

function readHint(id: string): string {
  return `Read the local entry with 'ari memory ${id}' and leave out what it holds, or keep the text in local knowledge with 'ari note --local'`;
}

function checkedFile(path: string): boolean {
  return INSTRUCTION_FILES.includes(path) || CHECKED_DIRECTORIES.some((directory) => isDirectChild(path, directory));
}

function exemptionSource(path: string): boolean {
  return INSTRUCTION_FILES.includes(path) || isDirectChild(path, KNOWLEDGE_DIRECTORY);
}

function isDirectChild(path: string, directory: string): boolean {
  return (
    path.startsWith(directory) && path.endsWith(MARKDOWN) && !path.slice(directory.length).includes(PATH_SEPARATOR)
  );
}
