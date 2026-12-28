import type { Act } from "./reference-guard";
import { loadSource } from "./reference-kit";

type Json = Record<string, unknown>;
type Item = Json & {
  code: string | null;
  command: string | null;
  kind: string;
  lines: string[];
  stage: string | null;
  task: string | null;
  worktree: string;
};
type StoredRecord = Json & { id: string; question: string | null; stage: number; status: string };
type Proposal = Json & { answer?: string; onto?: string; reason?: string };
type Candidate = {
  afterContract?: boolean;
  decision?: Json & { by?: string };
  frozen?: Json;
  held?: Json & { holder: string; proposals: unknown; root: string; stored: { task: { record: StoredRecord } } };
  item: Item;
  proposal?: Proposal | null;
  status?: Json & { sha256: string; root: string };
  subject: "task" | "trust";
  worktrees?: string[];
};
type Inbox = { candidates: Candidate[]; command: string | null; warnings: string[] };
type Choice = Json & { decision?: Json; state?: { root: string }; status?: { root: string } };
type Pick = [index: number, typed: string | null];

const VIEW_VERSION = 1;
const PARSER_WORDS = /^(Skipped the proposal file .*?)(?:JSON Parse error: |Unexpected end of JSON).*$/;
const NO_JSON = "JSON Parse error: <words>";
const WAITING_FOR_NAME = "waits";
const NO_CODE = "none";

const worded = (text: string): string => text.replace(PARSER_WORDS, `$1${NO_JSON}`);

export async function inboxActs(root: string): Promise<Record<string, Act>> {
  const { sha256Hex } = await loadSource("domain/hash.ts");
  const { itemCode } = await loadSource("services/approvals/digest.ts");
  const { lastAsked } = await loadSource("services/approvals/displayed.ts");
  const { collectInbox, findHolding } = await loadSource("services/approvals/inbox.ts");
  const items = await loadSource("services/approvals/items.ts");
  const choices = await loadSource("services/approvals/choices.ts");

  const { proposalBasis } = await loadSource("services/approvals/proposal-schema.ts");
  const { writeProposal } = await loadSource("services/approvals/proposals.ts");
  const { readRecord } = await loadSource("services/store.ts");

  const known = (task: string): StoredRecord | null => {
    try {
      return readRecord(root, task);
    } catch {
      return null;
    }
  };
  const viewOf = ({ decision, frozen, held, item, proposal, status }: Candidate): Json => {
    if (held === undefined) return { configSha256: status?.sha256, kind: "config", v: VIEW_VERSION };
    const { record } = held.stored.task;
    const { answer, onto, reason } = proposal ?? {};
    return {
      answerSha256: answer === undefined ? null : sha256Hex(answer),
      basis: {
        lastBlockedAt: lastAsked(record),
        question: record.question,
        stage: record.stage,
        status: record.status,
      },
      by: item.kind === "stage" ? decision?.by : (stageApprover.get(held.root + record.id) ?? null),
      frozen,
      holder: held.holder,
      kind: item.kind,
      onto: onto ?? null,
      reasonSha256: reason === undefined ? null : sha256Hex(reason),
      stage: item.stage,
      task: record.id,
      v: VIEW_VERSION,
    };
  };
  const stageApprover = new Map<string, unknown>();

  const named = (text: string | null, all: readonly Candidate[]): string | null => {
    if (text === null) return null;
    return all.reduce(
      (named, { item }) =>
        item.code === null ? named : named.replaceAll(item.code, `<${item.kind} ${item.task ?? item.worktree}>`),
      text,
    );
  };
  const read = async (): Promise<Inbox> => {
    const inbox = (await collectInbox(root)) as Inbox;
    stageApprover.clear();
    for (const { decision, held, item } of inbox.candidates) {
      if (item.kind === "stage" && held !== undefined) {
        stageApprover.set(held.root + held.stored.task.record.id, decision?.by === "" ? null : decision?.by);
      }
    }
    return inbox;
  };
  const told = (candidate: Candidate, all: readonly Candidate[]): Json => {
    const { afterContract, decision, item, worktrees } = candidate;
    const view = viewOf(candidate);
    if (item.code !== null && itemCode(view) !== item.code) throw new Error(`Another view of ${JSON.stringify(item)}`);
    return {
      afterContract: afterContract ?? null,
      decision: decision ?? null,
      item: { ...item, code: item.code === null ? null : WAITING_FOR_NAME, command: named(item.command, all) },
      view: item.code === null ? null : view,
      worktrees: worktrees ?? null,
    };
  };
  const toldChoice = (choice: Choice, all: readonly Choice[]): Json => ({
    afterContract: choice.afterContract ?? null,
    author: choice.author ?? null,
    coded: choice.code !== null,
    decision: choice.decision ?? null,
    follows: choices.followsContract(choice, all),
    kind: choices.kindOf(choice),
    root: choices.rootOf(choice),
    stage: choice.stage ?? null,
  });
  return {
    accept: async (picks: Array<number | string>, times = 1) => {
      const { candidates } = await read();
      const codes = picks.map((pick) => (typeof pick === "string" ? pick : (candidates[pick]?.item.code ?? NO_CODE)));
      const several = Array.from({ length: times }, () => candidates).flat();
      try {
        const found: Candidate[] = choices.candidatesWith(several, codes);
        choices.requireComplete(found);
        return found.map(({ item }) => [item.kind, item.task]);
      } catch (error) {
        if (error instanceof Error) error.message = named(error.message, candidates) ?? "";
        throw error;
      }
    },
    choiceOf: async (decision) => toldChoice(await choices.choiceOf(root, decision), []),
    choose: async (picks: Pick[]) => {
      const { candidates } = await read();
      if (picks.some(([index]) => candidates[index] === undefined)) throw new Error("No such candidate");
      const chosen = picks.map(([index, typed]) => choices.chosen(candidates[index], typed));
      const ordered: Choice[] = choices.inRecordingOrder(chosen);
      choices.requireContracts(ordered);
      return ordered.map((choice) => toldChoice(choice, ordered));
    },
    holder: async (id) => {
      const { held, warnings } = await findHolding(root, id);
      if (held === null) return { held: null, warnings: warnings.map(worded) };
      const { holder, proposals, stored } = held;
      return { held: [holder, held.root, stored.task.record.status, proposals], warnings: warnings.map(worded) };
    },
    inbox: async () => {
      const { candidates, command, warnings } = await read();
      return {
        candidates: candidates.map((candidate) => told(candidate, candidates)),
        command: named(command, candidates),
        warnings: warnings.map(worded),
      };
    },
    proposed: async (task, { author, ...given }) => {
      const basis = proposalBasis(known(task) ?? { history: [] });
      const proposedAt = new Date().toISOString();
      await writeProposal(root, { author, basis, proposedAt, task, v: VIEW_VERSION, worktree: root, ...given });
    },
    refusal: async (id, kind, proposed) => {
      const { held } = await findHolding(root, id);
      return held === null ? "no holder" : items.proposalRefusal(held, kind, proposed);
    },
  };
}
