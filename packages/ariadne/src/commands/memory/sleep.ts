import { resolve } from "node:path";
import { args, UsageError } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
import { repositoryRoot } from "../../services/repo";
import { type AppliedProposal, applyProposal, type SleepReport, sleep as sleepPass } from "../../services/sleep";

const NONE = "none";

export const sleep = defineCommand({
  name: "sleep",
  description: "Consolidate memory: prune journals, archive duplicates, decay and enforce the budget",
  args: args({
    apply: { description: "Apply a validated JSON proposal of merges, promotions and archives", type: "string" },
    force: {
      default: false,
      description: "With --apply, allow retiring constraint and decision entries",
      type: "boolean",
    },
  }),
  json: true,
  examples: ["ari sleep", "ari sleep --json", "ari sleep --apply proposal.json"],
  run: async (ctx) => {
    const root = await repositoryRoot(process.cwd());
    const { apply, force } = ctx.args;
    if (apply === undefined) {
      if (force) throw new UsageError("--force applies only with --apply", "Run 'ari sleep --apply <file> --force'");
      ctx.output.result(await sleepPass(root), renderReport);
      return;
    }
    ctx.output.result(await applyProposal(root, resolve(process.cwd(), apply), { force }), renderApplied);
  },
});

function renderReport(report: SleepReport): string {
  const archived = report.archived.map(
    (entry) => `  ${entry.id} (${entry.reason}${entry.supersededBy === null ? "" : ` of ${entry.supersededBy}`})`,
  );
  const { clusters, decisions, notes } = report.candidates;
  return [
    `Pruned journals: ${report.pruned.length === 0 ? NONE : report.pruned.map((item) => item.task).join(", ")}`,
    `Archived entries: ${archived.length === 0 ? NONE : ""}`.trimEnd(),
    ...archived,
    `Active knowledge: ${report.activeBytes} of ${report.maxBytes} bytes`,
    `Candidates: ${clusters.length} merge clusters, ${notes.length} unpromoted notes, ${decisions.length} overlapping decision pairs`,
    ...clusters.map((cluster) => `  merge? ${cluster.ids.join(", ")} (similarity ${cluster.similarity})`),
    ...notes.map((item) => `  promote? ${item.task} note ${item.note}: ${item.text.split("\n")[0] ?? ""}`),
    ...decisions.map((pair) => `  reconcile? ${pair.ids.join(" and ")}`),
  ].join("\n");
}

function renderApplied(applied: AppliedProposal): string {
  return [
    `Created: ${applied.created.length === 0 ? NONE : applied.created.map((entry) => entry.id).join(", ")}`,
    `Archived: ${applied.archived.length === 0 ? NONE : applied.archived.map((entry) => entry.id).join(", ")}`,
    `Promoted notes: ${applied.promoted.length === 0 ? NONE : applied.promoted.map((item) => `${item.task} ${item.notes.join(", ")}`).join("; ")}`,
  ].join("\n");
}
