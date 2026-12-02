import { Exit } from "@r5n/cli-core";
import { rankBm25 } from "../domain/bm25";
import { compareStrings } from "../domain/compare";
import { matchesAny } from "../domain/glob";
import { sha256Hex } from "../domain/hash";
import { stableStringify } from "../domain/json";
import { resolvePack, stageInstruction } from "../domain/packs";
import { estimateTokens, utf8ByteLength } from "../domain/tokens";
import type { FailedAttempt, JournalEvent, KnowledgeEntry, Note, Task } from "../domain/types";
import { currentStage } from "./gates";
import { journalTail } from "./journal";
import { isProtected, repositoryFiles, scopesOverlap } from "./knowledge";
import {
  appendJournal,
  CONTEXT_IDS_KEY,
  contractFile,
  listKnowledge,
  listProjectPacks,
  readActive,
  readConfig,
  readTask,
  stateDirectory,
} from "./store";
import type { Clock } from "./workflow";

export type ContextSectionName = "task" | "contract" | "failure" | "rules" | "notes" | "knowledge" | "journal";
export type ContextSection = {
  name: ContextSectionName;
  title: string;
  items: number;
  estimatedTokens: number;
  text: string;
};
export type ContextOmission = { section: ContextSectionName; count: number };
export type ContextPack = {
  task: string;
  budget: number;
  estimatedTokens: number;
  sha256: string;
  knowledge: string[];
  sections: ContextSection[];
  omitted: ContextOmission[];
  text: string;
};
export type ContextOptions = {
  id?: string;
  budget?: number;
  clock?: Clock;
  journal?: boolean;
  commandOutput?: boolean;
};

type Candidate = { section: ContextSectionName; text: string; knowledgeId: string | null };
type ContractText = { fields: string; body: string };
type OpenSection = { name: ContextSectionName; items: string[]; knowledge: string[] };

const BYTES_PER_TOKEN = 4;
const SECTION_SEPARATOR = "\n\n";
const ITEM_SEPARATOR = "\n";
const MIN_FENCE = 3;
const BACKTICK_RUNS = /`+/g;
const FENCE_LINE = /^ {0,3}(?:```|~~~)/;
const TRAILING_NEWLINES = /\n+$/;
const CONTINUATION = /\n/g;
const ITEM_INDENT = "\n  ";
const NONE = "none";
const PROTECTED_ORDER: Readonly<Record<string, number>> = { constraint: 0, decision: 1 };
const SECTIONS: Readonly<Record<ContextSectionName, { title: string; unit: string }>> = {
  contract: { title: "Contract", unit: "contract" },
  failure: { title: "Last failed attempt", unit: "failed attempt" },
  journal: { title: "Journal tail", unit: "journal event" },
  knowledge: { title: "Knowledge", unit: "knowledge entry" },
  notes: { title: "Task notes", unit: "task note" },
  rules: { title: "Constraints and decisions", unit: "constraint or decision entry" },
  task: { title: "Task", unit: "task header" },
};
const OMISSIBLE: readonly ContextSectionName[] = ["failure", "rules", "notes", "knowledge", "journal"];
const FINAL_Y = /y$/;

const systemClock: Clock = () => new Date().toISOString();

export async function buildContext(root: string, options: ContextOptions = {}): Promise<ContextPack> {
  const config = readConfig(root);
  const state = await stateDirectory(root);
  const id = options.id ?? requireActiveId(state);
  const budget = options.budget ?? config.context.budget;
  const { task } = readTask(root, id, config);
  const entries = listKnowledge(root).filter((entry) => entry.status === "active");
  const files = (await repositoryFiles(root)).filter((path) => matchesAny(path, task.contract.scope));
  const header = headerSection(root, task);
  const contract = contractSection(task);
  const candidates = [
    ...failureCandidates(task.record.lastFailure, options.commandOutput !== false),
    ...ruleCandidates(task, entries, files),
    ...noteCandidates(task.record.notes),
    ...knowledgeCandidates(task, entries, files),
    ...journalCandidates(journalTail(state, id, config.context.journalTail)),
  ];
  const pack = assemble(id, budget, header, contract, candidates);
  if (task.record.status !== "done" && options.journal !== false) {
    const at = (options.clock ?? systemClock)();
    const detail = { [CONTEXT_IDS_KEY]: pack.knowledge, tokens: pack.estimatedTokens };
    appendJournal(state, { at, detail, task: id, type: "context" });
  }
  return pack;
}

function requireActiveId(state: string): string {
  const pointer = readActive(state);
  if (pointer !== null) return pointer.task;
  throw new Exit("No task is active in this worktree", "Pass a task id: ari context <id>");
}

function assemble(
  id: string,
  budget: number,
  header: string,
  contract: ContractText,
  candidates: readonly Candidate[],
): ContextPack {
  const limit = budget * BYTES_PER_TOKEN;
  const whole = [header, joinBody(contract.fields, contract.body)];
  const everything = fillSections(candidates, utf8ByteLength(whole.join(SECTION_SEPARATOR)), Number.POSITIVE_INFINITY);
  const fits = utf8ByteLength(render(whole, everything.sections, null)) <= limit;
  const reserve = utf8ByteLength(`${SECTION_SEPARATOR}${footer(budget, countBySection(candidates))}`);
  const fixed = fits ? whole : [header, shortenedContract(id, header, contract, limit - reserve)];
  const fixedText = fixed.join(SECTION_SEPARATOR);
  const filled = fits ? everything : fillSections(candidates, utf8ByteLength(fixedText) + reserve, limit);
  const omitted = countBySection(filled.omitted);
  const text = render(fixed, filled.sections, omitted.length === 0 ? null : footer(budget, omitted));
  const sections: ContextSection[] = [
    sectionView("task", fixed[0] ?? "", 1),
    sectionView("contract", fixed[1] ?? "", 1),
    ...filled.sections.map((section) => sectionView(section.name, sectionText(section), section.items.length)),
  ];
  return {
    budget,
    estimatedTokens: estimateTokens(text),
    knowledge: filled.sections.flatMap((section) => section.knowledge),
    omitted,
    sections,
    sha256: sha256Hex(text),
    task: id,
    text,
  };
}

function shortenedContract(id: string, header: string, { body, fields }: ContractText, limit: number): string {
  const whole = joinBody(fields, body);
  if (utf8ByteLength([header, whole].join(SECTION_SEPARATOR)) <= limit) return whole;
  const note = `_The contract body is shortened to fit the budget; read ${contractFile(id)}._`;
  let room =
    limit - utf8ByteLength([header, joinBody(fields, note)].join(SECTION_SEPARATOR)) - SECTION_SEPARATOR.length;
  const kept: string[] = [];
  for (const line of body.split("\n")) {
    room -= utf8ByteLength(line) + 1;
    if (room < 0) break;
    kept.push(line);
  }
  const fences = kept.flatMap((line, index) => (FENCE_LINE.test(line) ? [index] : []));
  const closed = fences.length % 2 === 0 ? kept : kept.slice(0, fences.at(-1));
  return joinBody(fields, [closed.join("\n").trim(), note].filter((part) => part.length > 0).join(SECTION_SEPARATOR));
}

function joinBody(fields: string, body: string): string {
  return body.length === 0 ? fields : `${fields}${SECTION_SEPARATOR}${body}`;
}

function fillSections(candidates: readonly Candidate[], startBytes: number, limit: number) {
  const sections: OpenSection[] = [];
  const omitted: Candidate[] = [];
  let bytes = startBytes;
  for (const candidate of candidates) {
    const open = sections.at(-1);
    const joined = open?.name === candidate.section;
    const prefix = joined ? ITEM_SEPARATOR : `${SECTION_SEPARATOR}${heading(candidate.section)}${SECTION_SEPARATOR}`;
    const cost = utf8ByteLength(prefix) + utf8ByteLength(candidate.text);
    if (bytes + cost > limit) {
      omitted.push(candidate);
      continue;
    }
    bytes += cost;
    const target = joined && open ? open : { items: [], knowledge: [], name: candidate.section };
    if (target !== open) sections.push(target);
    target.items.push(candidate.text);
    if (candidate.knowledgeId !== null) target.knowledge.push(candidate.knowledgeId);
  }
  return { omitted, sections };
}

function render(fixed: readonly string[], sections: readonly OpenSection[], note: string | null): string {
  const parts = [...fixed, ...sections.map(sectionText)];
  return [...parts, ...(note === null ? [] : [note])].join(SECTION_SEPARATOR);
}

function sectionText(section: OpenSection): string {
  return `${heading(section.name)}${SECTION_SEPARATOR}${section.items.join(ITEM_SEPARATOR)}`;
}

function heading(name: ContextSectionName): string {
  return `## ${SECTIONS[name].title}`;
}

function sectionView(name: ContextSectionName, text: string, items: number): ContextSection {
  return { estimatedTokens: estimateTokens(text), items, name, text, title: SECTIONS[name].title };
}

function countBySection(candidates: readonly Candidate[]): ContextOmission[] {
  return OMISSIBLE.flatMap((section) => {
    const count = candidates.filter((candidate) => candidate.section === section).length;
    return count === 0 ? [] : [{ count, section }];
  });
}

function footer(budget: number, omitted: readonly ContextOmission[]): string {
  const parts = omitted.map(({ count, section }) => {
    const { unit } = SECTIONS[section];
    return `${count} ${count === 1 ? unit : `${unit.replace(FINAL_Y, "ie")}s`}`;
  });
  return `_Omitted to fit the budget of ${budget} tokens: ${parts.join(", ")}._`;
}

function headerSection(root: string, task: Task): string {
  const { contract, record } = task;
  const pack = resolvePack(contract.pack, listProjectPacks(root));
  const stage = currentStage(task, pack);
  const lines = [
    `# ${contract.id}: ${contract.title}`,
    "",
    `- Status: ${record.status}`,
    `- Pack: ${pack.name}`,
    `- Stage: ${stage.name} (${record.stage + 1} of ${pack.stages.length})`,
    `- Instruction: ${indent(stageInstruction(stage, contract.id))}`,
    ...(record.question === null ? [] : [`- Question: ${indent(record.question)}`]),
  ];
  return lines.join("\n");
}

function contractSection(task: Task): ContractText {
  const { contract } = task;
  const criteria = contract.criteria.map((criterion) => {
    const checks = criterion.checks.length === 0 ? NONE : criterion.checks.join(", ");
    return `- ${criterion.id}: ${indent(criterion.text)} (checks: ${checks})`;
  });
  const checks = contract.checks.map(
    (check) => `- ${check.name} (expect ${check.expect}, timeout ${check.timeoutSeconds}s): ${code(check.run)}`,
  );
  const invariants = contract.invariants.map((invariant) => `- ${code(invariant)}`);
  const lines = [
    heading("contract"),
    "",
    `Scope: ${globList(contract.scope)}`,
    `Lock: ${globList(contract.lock)}`,
    ...block("Criteria:", criteria),
    ...block("Checks:", checks),
    ...block("Invariants:", invariants),
  ];
  return { body: contract.body.trim(), fields: lines.join("\n") };
}

function block(title: string, lines: readonly string[]): string[] {
  return lines.length === 0 ? [`${title} ${NONE}`] : [title, ...lines];
}

function failureCandidates(failure: FailedAttempt | null, commandOutput: boolean): Candidate[] {
  if (failure === null) return [];
  const gates = failure.gates
    .filter((gate) => !gate.ok)
    .flatMap((gate) => [
      `- ${gate.gate}: ${indent(gate.summary)}`,
      ...gate.details.map((detail) => `  - ${indent(detail)}`),
      ...gate.checks
        .filter((check) => commandOutput && !check.ok && check.outputTail.length > 0)
        .map((check) => `  ${check.name} output:${ITEM_INDENT}${indent(fenced(check.outputTail))}`),
    ]);
  const text = [`Stage ${failure.stage} at ${failure.at}:`, ...gates].join("\n");
  return [{ knowledgeId: null, section: "failure", text }];
}

function ruleCandidates(task: Task, entries: readonly KnowledgeEntry[], files: readonly string[]): Candidate[] {
  return relevantRules(task, entries, files)
    .sort((left, right) => (PROTECTED_ORDER[left.kind] ?? 0) - (PROTECTED_ORDER[right.kind] ?? 0))
    .map((entry) => knowledgeCandidate("rules", entry));
}

function relevantRules(task: Task, entries: readonly KnowledgeEntry[], files: readonly string[]): KnowledgeEntry[] {
  return entries.filter((entry) => isProtected(entry) && scopesOverlap(entry.scope, task.contract.scope, files));
}

function noteCandidates(notes: readonly Note[]): Candidate[] {
  return notes
    .map((note, index) => ({ index, note }))
    .sort((left, right) => compareStrings(right.note.at, left.note.at) || right.index - left.index)
    .map(({ note }) => ({ knowledgeId: null, section: "notes", text: `- ${note.at}: ${indent(note.text)}` }));
}

function knowledgeCandidates(task: Task, entries: readonly KnowledgeEntry[], files: readonly string[]): Candidate[] {
  const rules = new Set(relevantRules(task, entries, files).map((entry) => entry.id));
  const others = entries.filter((entry) => !rules.has(entry.id));
  const byId = new Map(others.map((entry) => [entry.id, entry]));
  const { contract } = task;
  const query = [contract.title, contract.body, ...contract.criteria.map((criterion) => criterion.text)].join("\n");
  const ranked = rankBm25(
    query,
    others.map((entry) => ({ id: entry.id, text: entry.text })),
  );
  return ranked.flatMap(({ id }) => {
    const entry = byId.get(id);
    return entry === undefined ? [] : [knowledgeCandidate("knowledge", entry)];
  });
}

function knowledgeCandidate(section: ContextSectionName, entry: KnowledgeEntry): Candidate {
  const scope = entry.scope.length === 0 ? "" : ` (scope: ${globList(entry.scope)})`;
  return { knowledgeId: entry.id, section, text: `- ${entry.kind} ${code(entry.id)}${scope}: ${indent(entry.text)}` };
}

function journalCandidates(tail: readonly JournalEvent[]): Candidate[] {
  return tail.map((event) => ({
    knowledgeId: null,
    section: "journal",
    text: `- ${event.at} ${event.type} ${JSON.stringify(JSON.parse(stableStringify(event.detail)))}`,
  }));
}

function globList(globs: readonly string[]): string {
  return globs.length === 0 ? NONE : globs.map(code).join(", ");
}

function code(text: string): string {
  const fence = "`".repeat(longestBacktickRun(text) + 1);
  const padding = text.startsWith("`") || text.endsWith("`") ? " " : "";
  return `${fence}${padding}${text}${padding}${fence}`;
}

function fenced(text: string): string {
  const fence = "`".repeat(Math.max(MIN_FENCE, longestBacktickRun(text) + 1));
  return `${fence}\n${text.replace(TRAILING_NEWLINES, "")}\n${fence}`;
}

function longestBacktickRun(text: string): number {
  return Math.max(0, ...[...text.matchAll(BACKTICK_RUNS)].map((match) => match[0].length));
}

function indent(text: string): string {
  return text.replace(CONTINUATION, ITEM_INDENT);
}
