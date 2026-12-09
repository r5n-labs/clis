import { resolve } from "node:path";
import { args, type Output, positionals } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
import { archiveKnowledge, listEntries, searchKnowledge, showKnowledge } from "../../services/knowledge";
import { previewSleep, readSleepFacts, sleep as sleepPass } from "../../services/sleep";
import { applyProposal, previewProposal } from "../../services/sleep-apply";
import { sleepDue } from "../../services/sleep-due";
import { previewUndo, restoreKnowledge, undoSleep } from "../../services/sleep-undo";
import { listSnapshots, showSnapshot } from "../../services/snapshots/query";
import { restoreSnapshot } from "../../services/snapshots/restore";
import { saveSnapshot } from "../../services/snapshots/save";
import { listTasks } from "../../services/workflow";
import { projectRoot, requireOutsideRun } from "../shared";
import { renderListing, renderRestore, renderSave, renderView } from "../snapshot-render";
import { type MemoryFlags, type MemoryRequest, memoryRequest, type SleepRequest } from "./memory-modes";
import { renderEntries, renderEntry, renderSearch } from "./memory-render";
import { type DueResult, renderApplied, renderDue, renderReport, renderUndone } from "./sleep-render";

export const memory = defineCommand({
  args: args({
    all: { default: false, description: "With the list or --search: include archived entries", type: "boolean" },
    apply: {
      description: "With --sleep: apply a validated JSON proposal of merges, promotions and archives",
      type: "string",
    },
    archive: { default: false, description: "Archive the knowledge entry <id>", type: "boolean" },
    dryRun: {
      default: false,
      description: "With --restore or --sleep: show what would change and write nothing",
      type: "boolean",
    },
    force: {
      default: false,
      description: "With --archive: allow a constraint or decision; with --sleep --apply: allow retiring them",
      type: "boolean",
    },
    ifDue: {
      default: false,
      description: "With --sleep: run the pass only when sleep is due, otherwise say that nothing is due",
      type: "boolean",
    },
    reason: { description: "With --snapshot: why the snapshot is taken", type: "string" },
    restore: {
      default: false,
      description: "Write snapshot <id>'s design files back and print its context pack (people only)",
      type: "boolean",
    },
    search: { default: false, description: "Rank the knowledge entries against the words with BM25", type: "boolean" },
    sleep: {
      default: false,
      description: "Consolidate memory: prune journals, archive duplicates, decay and enforce the budget",
      type: "boolean",
    },
    snapshot: { default: false, description: "Save the plan and context pack of a task", type: "boolean" },
    snapshots: {
      default: false,
      description: "List saved snapshots and restores, or show snapshot <id>",
      type: "boolean",
    },
    task: { description: "With --snapshot or a bare --snapshots: the task (default: the active task)", type: "string" },
    unarchive: {
      default: false,
      description: "Give an archived entry back, byte for byte when the sleep ledger holds its original",
      type: "boolean",
    },
    undo: {
      default: false,
      description: "With --sleep: undo a sleep ledger entry (default: the latest that changed knowledge)",
      type: "boolean",
    },
  }),
  description: "Search, show and archive knowledge, save and browse snapshots, and run the sleep pass",
  examples: [
    "ari memory",
    "ari memory --search profile resolution",
    "ari memory build-uses-bun",
    'ari memory --snapshot --reason "Before the design review"',
    "ari memory --snapshots",
    "ari memory --snapshots 20261202T101530123Z --json",
    "ari memory --sleep --dry-run",
    "ari memory --sleep --undo",
  ],
  json: true,
  name: "memory",
  tier: "advanced",
  positionals: positionals({
    operands: { description: "Entry id, search words, snapshot id or sleep ledger id, by mode", variadic: true },
  }),
  run: async (ctx) => {
    const flags: MemoryFlags = ctx.args;
    const request = memoryRequest(flags, ctx.positionals.operands);
    if (request.kind === "restore") requireOutsideRun("ari memory --restore");
    await runRequest(ctx.output, await projectRoot(), request);
  },
});

async function runRequest(output: Output, root: string, request: MemoryRequest): Promise<void> {
  switch (request.kind) {
    case "list":
      output.result(listEntries(root, { all: request.all }), renderEntries);
      return;
    case "show": {
      const { tasks } = await listTasks(root);
      output.result(showKnowledge(root, request.id, tasks), renderEntry);
      return;
    }
    case "search":
      output.result(searchKnowledge(root, request.query, { all: request.all }), renderSearch);
      return;
    case "archive":
      output.result(
        archiveKnowledge(root, request.id, { force: request.force }),
        (entry) => `Archived ${entry.kind} ${entry.id}`,
      );
      return;
    case "unarchive":
      output.result(await restoreKnowledge(root, request.id), (entry) => `Restored ${entry.kind} ${entry.id}`);
      return;
    case "snapshot":
      output.result(await saveSnapshot(root, { reason: request.reason, task: request.task }), renderSave);
      return;
    case "snapshots":
      output.result(await listSnapshots(root, { task: request.task }), renderListing);
      return;
    case "snapshot-view":
      output.result(await showSnapshot(root, request.id), renderView);
      return;
    case "restore":
      output.result(await restoreSnapshot(root, request.id, { dryRun: request.dryRun }), renderRestore);
      return;
    case "sleep":
      await runSleep(output, root, request.options, request.ledger);
      return;
  }
}

async function runSleep(output: Output, root: string, options: SleepRequest, ledger?: string): Promise<void> {
  const { apply, dryRun, force, ifDue, undo } = options;
  if (undo) {
    output.result(dryRun ? await previewUndo(root, ledger) : await undoSleep(root, ledger), renderUndone);
    return;
  }
  if (apply !== undefined) {
    const file = resolve(process.cwd(), apply);
    output.result(
      dryRun ? previewProposal(root, file, { force }) : await applyProposal(root, file, { force }),
      renderApplied,
    );
    return;
  }
  if (ifDue) {
    const due = sleepDue(await readSleepFacts(root));
    const result: DueResult = { due, sleep: due.due ? await consolidate(root, dryRun) : null };
    output.result(result, renderDue);
    return;
  }
  output.result(await consolidate(root, dryRun), renderReport);
}

function consolidate(root: string, dryRun: boolean): ReturnType<typeof previewSleep> | ReturnType<typeof sleepPass> {
  return dryRun ? previewSleep(root) : sleepPass(root);
}
