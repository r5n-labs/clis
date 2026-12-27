import { inputLines, loadSource, type Query } from "./reference-kit";

type Reading = {
  text: string;
  path: string;
  contractPath: string;
  criteria: string[];
  sections: string[];
  traceable: boolean;
};
type Named = { contract: { id: string } };
type NextCase = {
  active: string | null;
  claimed: string[];
  invalid: { hint: string; id: string; problem: string }[];
  tasks: Named[];
  uncovered: [string, string][];
};
type Gate = { ok: boolean };
type OutcomeCase = { gates: Gate[]; record: unknown; stage: string };
type SummaryCase = { agent: string; files: number; summary: string };
type LimitCase = {
  agent: { config: { timeoutSeconds?: number }; name: string } | null;
  checkTimeoutSeconds: number;
  review: { timeoutSeconds?: number };
};

const AT = "2026-11-29T10:00:00.000Z";
const SUMMARY_KINDS = ["passed", "failed", "escalated", "unavailable"];
const HELD = ["local text", "private data"];

export const workflowQueries: Record<string, Query> = {
  "design-reports": async () => {
    const { designReport } = await loadSource("domain/design.ts");
    return inputLines<Reading>(({ sections, traceable, ...reading }) => {
      const { filled, problems, traced } = designReport({ ...reading, requirements: { sections, traceable } });
      return JSON.stringify([filled, traced, problems]);
    });
  },
  "design-templates": async () => {
    const { designTemplate } = await loadSource("domain/design.ts");
    return inputLines<[string, string[]]>(([title, required]) => JSON.stringify(designTemplate(title, required)));
  },
  "gate-outcomes": async () => {
    const o = await loadSource("domain/outcomes.ts");
    return inputLines<OutcomeCase>(({ gates, record, stage }) =>
      JSON.stringify([
        o.classifyStage(gates),
        gates.map((gate) => [o.gateClass(gate), o.escalationQuestion(gate)]),
        o.escalationOf(gates),
        o.unavailableProblems(gates),
        o.holdsWaitingResult(record, stage),
        o.approvalsSinceWait(record, stage),
        o.notesSinceWait(record),
        o.isWaiting(record, stage),
      ]),
    );
  },
  "next-actions": async () => {
    const { nextAction, startableTasks } = await loadSource("domain/next.ts");
    const { availablePacks } = await loadSource("domain/packs.ts");
    const packs = availablePacks([]);
    return inputLines<NextCase>(({ active, claimed, invalid, tasks, uncovered }) => {
      const next = nextAction({
        active: active === null ? null : { since: AT, task: active },
        claimed: new Set(claimed),
        invalid,
        packs,
        tasks,
        uncoveredLocks: new Map(uncovered),
      });
      const candidates = tasks.filter((task) => !claimed.includes(task.contract.id));
      const startable = (startableTasks(tasks, candidates) as Named[]).map((task) => task.contract.id);
      return `${JSON.stringify(next)} ${startable.join(" ")}`;
    });
  },
  "outcome-words": async () => {
    const o = await loadSource("domain/outcomes.ts");
    return inputLines<SummaryCase>(({ agent, files, summary }) =>
      JSON.stringify([
        SUMMARY_KINDS.map((kind) => o.reviewSummary(agent, kind)),
        HELD.map((held) => o.ariFilesHeld(files, held)),
        o.reviewSummaryKind(summary),
        o.reviewSummaryAgent(summary),
        o.questionDetail(summary),
        o.waitingInstruction(agent, summary),
      ]),
    );
  },
  "review-limits": async () => {
    const { reviewLimit, reviewLimitDetail } = await loadSource("domain/review-limit.ts");
    return inputLines<LimitCase>(({ agent, ...config }) => reviewLimitDetail(reviewLimit(config, agent)));
  },
};
