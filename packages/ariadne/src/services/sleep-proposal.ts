import { existsSync, readFileSync } from "node:fs";
import { Exit } from "@r5n/cli-core";
import { sha256Hex } from "../domain/hash";
import type { AriConfig, KnowledgeEntry, TaskRecord } from "../domain/types";
import {
  readList,
  readNonEmptyString,
  readNonNegativeInteger,
  readObject,
  readOptional,
  readRequired,
  readString,
  type UnknownRecord,
  withValidation,
} from "../domain/validate";
import {
  type EntryDraft,
  isChangeable,
  isProtected,
  protectedBytes,
  protectedDraftBytes,
  readDraft,
} from "./knowledge";
import { committableMessages, entryTexts, type LocalTier } from "./privacy-guard";

export type Proposal = {
  merges: ProposedMerge[];
  promotions: ProposedPromotion[];
  archive: string[];
  reason: string | null;
};
export type ProposedMerge = { replace: string[]; entry: EntryDraft };
export type ProposedPromotion = { task: string; notes: number[]; entry: EntryDraft };
export type ReadProposal = { proposal: Proposal; sha256: string };

export const PROPOSAL_HINT = "Fix the proposal file, then run 'ari memory --sleep --apply <file>' again";

const PROPOSAL_KEYS = ["merges", "promotions", "archive", "reason"];
const MERGE_KEYS = ["replace", "entry"];
const PROMOTION_KEYS = ["task", "notes", "entry"];
const ENTRY_KEYS = ["kind", "scope", "text"];
const MIN_MERGED = 1;

export function readProposalFile(path: string, config: AriConfig): ReadProposal {
  if (!existsSync(path)) throw new Exit(`The proposal file ${path} does not exist`, PROPOSAL_HINT);
  const bytes = readFileSync(path);
  let value: unknown;
  try {
    value = JSON.parse(bytes.toString("utf8"));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Exit(`The proposal file ${path} is not valid JSON (${reason})`, PROPOSAL_HINT);
  }
  const proposal = withValidation("sleep proposal", PROPOSAL_HINT, () =>
    readProposal(value, config.knowledge.maxEntryBytes),
  );
  return { proposal, sha256: sha256Hex(bytes) };
}

export function proposalProblems(
  proposal: Proposal,
  entries: ReadonlyMap<string, KnowledgeEntry>,
  records: ReadonlyMap<string, TaskRecord>,
  force: boolean,
): string[] {
  const problems: string[] = [];
  const claimed = new Map<string, string>();
  const claim = (id: string, where: string): void => {
    const entry = entries.get(id);
    const previous = claimed.get(id);
    if (entry === undefined) problems.push(`${where} names the unknown entry "${id}"`);
    else if (!isChangeable(entry)) {
      problems.push(`${where} names "${id}", whose file agent CLIs load as instructions; ari leaves it as it is`);
    } else if (entry.status !== "active") problems.push(`${where} names the archived entry "${id}"`);
    else if (isProtected(entry) && !force) {
      problems.push(`${where} retires the ${entry.kind} "${id}"; pass --force to retire ${entry.kind} entries`);
    }
    if (previous !== undefined) problems.push(`${where} names "${id}", which ${previous} already retires`);
    claimed.set(id, where);
  };
  proposal.merges.forEach((merge, index) => {
    if (merge.replace.length < MIN_MERGED) problems.push(`merges[${index}].replace is empty`);
    merge.replace.forEach((id, item) => {
      claim(id, `merges[${index}].replace[${item}]`);
    });
  });
  proposal.archive.forEach((id, index) => {
    claim(id, `archive[${index}]`);
  });
  const promoted = new Map<string, Set<number>>();
  proposal.promotions.forEach((promotion, index) => {
    const where = `promotions[${index}]`;
    const record = records.get(promotion.task);
    if (record === undefined) {
      problems.push(`${where}.task names the unknown or unreadable task "${promotion.task}"`);
      return;
    }
    if (promotion.notes.length === 0) problems.push(`${where}.notes is empty`);
    const seen = promoted.get(promotion.task) ?? new Set<number>();
    for (const note of promotion.notes) {
      const found = record.notes[note];
      if (found === undefined) problems.push(`${where}.notes names note ${note}, but "${promotion.task}" has none`);
      else if (found.promoted) problems.push(`${where}.notes names note ${note}, which is already promoted`);
      if (seen.has(note)) problems.push(`${where}.notes names note ${note} of "${promotion.task}" twice`);
      seen.add(note);
    }
    promoted.set(promotion.task, seen);
  });
  return problems;
}

export function committedTextProblems(proposal: Proposal, tier: LocalTier): string[] {
  const drafts = [
    ...proposal.merges.map((merge, index) => ({ entry: merge.entry, where: `merges[${index}].entry` })),
    ...proposal.promotions.map((promotion, index) => ({ entry: promotion.entry, where: `promotions[${index}].entry` })),
  ];
  const texts = drafts.flatMap(({ entry, where }) => entryTexts(entry, where, `${where}.scope`));
  return committableMessages(texts, tier);
}

export function budgetProblems(
  proposal: Proposal,
  entries: ReadonlyMap<string, KnowledgeEntry>,
  maxBytes: number,
): string[] {
  const current = [...entries.values()];
  const retired = new Set([...proposal.merges.flatMap((merge) => merge.replace), ...proposal.archive]);
  const created = [...proposal.merges, ...proposal.promotions].map(({ entry }) => entry);
  const before = protectedBytes(current);
  const after = protectedBytes(current.filter((entry) => !retired.has(entry.id))) + protectedDraftBytes(created);
  if (after <= before || after <= maxBytes) return [];
  return [
    `the proposal would take the active constraints and decisions to ${after} bytes, over knowledge.maxBytes (${maxBytes})`,
  ];
}

function readProposal(value: unknown, limit: number): Proposal {
  const raw = readObject(value, "proposal", PROPOSAL_KEYS);
  return {
    archive: readOptional(raw.archive, [], (items) => readList(items, "archive", readString)),
    merges: readOptional(raw.merges, [], (items) =>
      readList(items, "merges", (item, path) => {
        const merge = readObject(item, path, MERGE_KEYS);
        return {
          entry: readEntry(merge.entry, `${path}.entry`, limit),
          replace: readRequired(merge.replace, `${path}.replace`, (list, listPath) =>
            readList(list, listPath, readString),
          ),
        };
      }),
    ),
    promotions: readOptional(raw.promotions, [], (items) =>
      readList(items, "promotions", (item, path) => {
        const promotion = readObject(item, path, PROMOTION_KEYS);
        return {
          entry: readEntry(promotion.entry, `${path}.entry`, limit),
          notes: readRequired(promotion.notes, `${path}.notes`, (list, listPath) =>
            readList(list, listPath, readNonNegativeInteger),
          ),
          task: readRequired(promotion.task, `${path}.task`, readString),
        };
      }),
    ),
    reason: readOptional(raw.reason, null, (field) => readNonEmptyString(field, "reason").trim()),
  };
}

function readEntry(value: unknown, path: string, limit: number): EntryDraft {
  const entry: UnknownRecord = readRequired(value, path, (item, itemPath) => readObject(item, itemPath, ENTRY_KEYS));
  return readDraft({ kind: entry.kind, scope: entry.scope ?? [], text: entry.text }, path, limit);
}
