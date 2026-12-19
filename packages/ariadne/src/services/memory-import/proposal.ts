import { existsSync, readFileSync, realpathSync } from "node:fs";
import { isAbsolute, relative, sep } from "node:path";
import { Exit, errorMessage } from "@r5n/cli-core";
import { sha256Hex } from "../../domain/hash";
import { normaliseText } from "../../domain/knowledge";
import { describeFlag, foldedLine, type PrivacyFlag, scanPrivacy } from "../../domain/privacy";
import { isLocalId } from "../../domain/quote";
import { utf8ByteLength } from "../../domain/tokens";
import type { KnowledgeEntry } from "../../domain/types";
import {
  childPath,
  readBoolean,
  readList,
  readNonEmptyString,
  readObject,
  readRequired,
  ValidationError,
} from "../../domain/validate";
import { isPersonalType, type ScannedFile } from "../claude-memory/scan";
import { type EntryDraft, protectedBytes, protectedDraftBytes, readDraft } from "../knowledge";
import { activeTextBytes } from "../local-knowledge";
import { entryTexts, keptCopyMessages, keptIndex, type LocalTier, localCopyMessages } from "../privacy-guard";
import { isIgnored, worktreeRoots } from "../repo";
import { readSha256 } from "./ledger-schema";

export type ImportProposalEntry = EntryDraft & { local: boolean; from: string[]; position: number };
export type ImportProposal = { entries: ImportProposalEntry[]; rejected: string[]; reason: string | null };
export type ReadImportProposal = { proposal: ImportProposal; sha256: string; problems: string[] };
export type ProposalFacts = {
  directory: string;
  files: readonly ScannedFile[];
  committed: readonly KnowledgeEntry[];
  tier: LocalTier;
  maxBytes: number;
};

export const IMPORT_PROPOSAL_HINT = "Fix the proposal file, then run 'ari memory --import --apply <file>' again";

const PROPOSAL_KEYS = ["source", "entries", "rejected", "reason"];
const ENTRY_KEYS = ["kind", "scope", "text", "local", "from"];
const SOURCE = "claude";
const GIT_ENTRY = ".git";
const PARENT = "..";
const NOTHING_TO_APPLY = "the proposal has no entries and rejects no file, so there is nothing to apply";
const FLAG_JOINER = " and ";
const MAKE_LOCAL = 'set "local": true or rewrite it';

export function readImportProposalFile(path: string, maxEntryBytes: number): ReadImportProposal {
  if (!existsSync(path)) throw new Exit(`The proposal file ${path} does not exist`, IMPORT_PROPOSAL_HINT);
  const bytes = readFileSync(path);
  let value: unknown;
  try {
    value = JSON.parse(bytes.toString("utf8"));
  } catch (error) {
    throw new Exit(`The proposal file ${path} is not valid JSON (${errorMessage(error)})`, IMPORT_PROPOSAL_HINT);
  }
  const problems: string[] = [];
  const proposal = readProposal(value, maxEntryBytes, problems);
  return { problems, proposal, sha256: sha256Hex(bytes) };
}

function readProposal(value: unknown, limit: number, problems: string[]): ImportProposal {
  const empty: ImportProposal = { entries: [], reason: null, rejected: [] };
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    problems.push("the proposal must be a JSON object");
    return empty;
  }
  const raw = value as Record<string, unknown>;
  for (const key of Object.keys(raw).filter((name) => !PROPOSAL_KEYS.includes(name))) {
    problems.push(`the proposal has the unknown key ${JSON.stringify(key)}; expected ${PROPOSAL_KEYS.join(", ")}`);
  }
  if (raw.source === undefined) problems.push(`source is required and must be "${SOURCE}"`);
  else if (raw.source !== SOURCE) problems.push(`source must be "${SOURCE}", got ${JSON.stringify(raw.source)}`);
  const entries = items(raw.entries, "entries", problems, (item, path, position) =>
    readEntry(item, path, limit, position),
  );
  const rejected = items(raw.rejected, "rejected", problems, readSha256);
  const reason = collect(problems, null, () =>
    raw.reason === undefined ? null : readNonEmptyString(raw.reason, "reason").trim(),
  );
  if (!hasItems(raw.entries) && !hasItems(raw.rejected)) problems.push(NOTHING_TO_APPLY);
  return { entries, reason, rejected };
}

function hasItems(value: unknown): boolean {
  return Array.isArray(value) && value.length > 0;
}

function items<T>(
  value: unknown,
  path: string,
  problems: string[],
  read: (item: unknown, itemPath: string, position: number) => T,
): T[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    problems.push(`${path} must be a list`);
    return [];
  }
  return value.flatMap((item, index) => {
    const itemPath = childPath(path, index);
    const parsed = collect<T | null>(problems, null, () => read(item, itemPath, index));
    return parsed === null ? [] : [parsed];
  });
}

function collect<T>(problems: string[], fallback: T, read: () => T): T {
  try {
    return read();
  } catch (error) {
    if (!(error instanceof ValidationError)) throw error;
    problems.push(error.message);
    return fallback;
  }
}

function readEntry(value: unknown, path: string, limit: number, position: number): ImportProposalEntry {
  const raw = readObject(value, path, ENTRY_KEYS);
  const draft = readDraft({ kind: raw.kind, scope: raw.scope ?? [], text: raw.text }, path, limit);
  const local = readRequired(raw.local, `${path}.local`, readBoolean);
  const from = readRequired(raw.from, `${path}.from`, (list, listPath) => readList(list, listPath, readSha256));
  if (from.length === 0) throw new ValidationError(`${path}.from must name at least one file`);
  return { ...draft, from, local, position };
}

export function proposalProblems(proposal: ImportProposal, facts: ProposalFacts): string[] {
  const problems: string[] = [];
  const current = new Map(
    facts.files.flatMap((file) => (file.sha256 === null || file.skipped !== null ? [] : [[file.sha256, file]])),
  );
  const unknown = (sha256: string, where: string): void => {
    if (current.has(sha256)) return;
    problems.push(
      `${where} names ${sha256}, which no file in ${facts.directory} has now; run 'ari memory --import' again`,
    );
  };
  const rejected = new Set(proposal.rejected);
  proposal.rejected.forEach((sha256, index) => {
    unknown(sha256, `rejected[${index}]`);
  });
  const seen = new Map<string, number>();
  const local = facts.tier.entries;
  const active = [...facts.committed, ...local].filter((entry) => entry.status === "active");
  const kept = keptIndex(
    proposal.entries
      .filter((entry) => entry.local)
      .map((entry) => ({ id: `entries[${entry.position}]`, text: entry.text })),
    facts.tier,
  );
  proposal.entries.forEach((entry) => {
    const where = `entries[${entry.position}]`;
    entry.from.forEach((sha256, item) => {
      unknown(sha256, `${where}.from[${item}]`);
      if (rejected.has(sha256)) problems.push(`${sha256} is both in ${where}.from and in rejected`);
    });
    if (!entry.local) problems.push(...committedProblems(entry, where, current));
    const normalised = normaliseText(entry.text);
    const twin = active.find((known) => normaliseText(known.text) === normalised);
    if (twin !== undefined) {
      problems.push(
        isLocalId(twin.id) && !entry.local
          ? `${where} repeats the local entry ${twin.id}; local entries stay in this clone`
          : `${where} repeats the active entry ${twin.id}`,
      );
    }
    if (!entry.local) {
      const texts = entryTexts(entry, where, `${where}.scope`);
      problems.push(...localCopyMessages(texts, facts.tier), ...keptCopyMessages(texts, kept));
    }
    const earlier = seen.get(normalised);
    if (earlier !== undefined) problems.push(`${where} repeats entries[${earlier}]`);
    else seen.set(normalised, entry.position);
  });
  const adding = proposal.entries.filter((entry) => entry.local).map((entry) => utf8ByteLength(entry.text));
  const after = activeTextBytes(local) + adding.reduce((sum, bytes) => sum + bytes, 0);
  if (adding.length > 0 && after > facts.maxBytes) {
    problems.push(
      `the local entries would take the active local knowledge to ${after} bytes, over knowledge.maxBytes (${facts.maxBytes})`,
    );
  }
  problems.push(...committedBudgetProblems(proposal, facts));
  return [...new Set(problems)];
}

function committedBudgetProblems(proposal: ImportProposal, facts: ProposalFacts): string[] {
  const adding = protectedDraftBytes(proposal.entries.filter((entry) => !entry.local));
  const after = protectedBytes(facts.committed) + adding;
  if (adding === 0 || after <= facts.maxBytes) return [];
  return [
    `the proposal would take the committed constraints and decisions to ${after} bytes, over knowledge.maxBytes (${facts.maxBytes})`,
  ];
}

function committedProblems(
  entry: ImportProposalEntry,
  where: string,
  current: ReadonlyMap<string, ScannedFile>,
): string[] {
  const problems: string[] = [];
  const flags = scanPrivacy(foldedLine(entry.text));
  if (flags.length > 0) {
    const found = flags.map(({ flag, line }) => `${describeFlag(flag)} (line ${line})`).join(FLAG_JOINER);
    problems.push(`${where} would be committed, but its text holds ${found}; ${MAKE_LOCAL}`);
  }
  entry.scope.forEach((glob, index) => {
    const found = describedKinds(scanPrivacy(glob, "commit"));
    if (found.length > 0)
      problems.push(`${where}.scope[${index}] would be committed, but it holds ${found}; ${MAKE_LOCAL}`);
  });
  const files = entry.from.map((sha256) => current.get(sha256));
  if (files.length > 0 && files.every((file) => file !== undefined && isPersonalType(file))) {
    problems.push(`${where} would commit a fact from a personal memory file; set "local": true`);
  }
  return problems;
}

function describedKinds(flags: readonly PrivacyFlag[]): string {
  return [...new Set(flags.map(({ flag }) => describeFlag(flag)))].join(FLAG_JOINER);
}

export async function proposalPathProblem(root: string, file: string): Promise<string | null> {
  if (!existsSync(file)) return null;
  const real = realpathSync(file);
  for (const worktree of await worktreeRoots(root)) {
    const base = existsSync(worktree) ? realpathSync(worktree) : worktree;
    const inside = relative(base, real);
    if (inside.length === 0 || inside === PARENT || inside.startsWith(`${PARENT}${sep}`) || isAbsolute(inside)) {
      continue;
    }
    if (inside === GIT_ENTRY || inside.startsWith(`${GIT_ENTRY}${sep}`)) continue;
    if (await isIgnored(base, real)) continue;
    return `${file} is inside ${base} and not ignored by git, so a commit could carry its private text; write the proposal outside the repository, for example in $TMPDIR`;
  }
  return null;
}
