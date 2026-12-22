import { resolve } from "node:path";
import { args, canPrompt, type Output, positionals, UsageError } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
import { needsFiles } from "../../domain/entry-filter";
import {
  archiveKnowledge,
  listEntries,
  repositoryFiles,
  searchKnowledge,
  showKnowledge,
} from "../../services/knowledge";
import { localDirectory } from "../../services/local-knowledge";
import { applyImport, previewImport } from "../../services/memory-import/apply";
import { importCandidates, importContext } from "../../services/memory-import/candidates";
import { previewImportUndo, undoImport } from "../../services/memory-import/undo";
import {
  previewSleep,
  readSleepFacts,
  type SleepPreview,
  type SleepReport,
  sleep as sleepPass,
} from "../../services/sleep";
import { applyProposal, previewProposal } from "../../services/sleep-apply";
import { sleepDue } from "../../services/sleep-due";
import { previewUndo, restoreKnowledge, undoSleep } from "../../services/sleep-undo";
import { listSnapshots, showSnapshot } from "../../services/snapshots/query";
import { restoreSnapshot } from "../../services/snapshots/restore";
import { saveSnapshot } from "../../services/snapshots/save";
import { taskNotes, taskNotesListing } from "../../services/task-notes";
import { listTasks } from "../../services/workflow";
import { projectRoot, requireOutsideRun, SUPERSEDE_IN_RUN_HINT, warned } from "../shared";
import { renderListing, renderRestore, renderSave, renderView } from "../snapshot-render";
import { browseMemory } from "./browse";
import { renderCandidates, renderImportApplied, renderImportUndone } from "./import-render";
import {
  BROWSE_TERMINAL_HINT,
  type ImportRequest,
  type MemoryFlags,
  type MemoryRequest,
  memoryRequest,
  type SleepRequest,
} from "./memory-modes";
import {
  renderArchived,
  renderEntries,
  renderEntry,
  renderNotesListing,
  renderSearch,
  renderTaskNotes,
  renderUnarchived,
} from "./memory-render";
import { type DueResult, renderApplied, renderDue, renderReport, renderUndone } from "./sleep-render";

const BROWSE_POINTER = "Browse interactively with 'ari memory --browse'.";
const LINK_COMMAND = "ari memory --archive --superseded-by";

export const memory = defineCommand({
  args: args({
    all: { default: false, description: "With the list or --search: include archived entries", type: "boolean" },
    apply: {
      description:
        "With --sleep: apply a validated JSON proposal of merges, promotions and archives; with --import: apply an import proposal",
      type: "string",
    },
    archive: { default: false, description: "Archive the knowledge entry <id>", type: "boolean" },
    browse: {
      default: false,
      description: "Browse knowledge, task notes and snapshots interactively; needs a terminal",
      type: "boolean",
    },
    dryRun: {
      default: false,
      description:
        "With --restore, --sleep, --import --apply or --import --undo: show what would change and write nothing",
      type: "boolean",
    },
    force: {
      default: false,
      description: "With --archive: allow a constraint or decision; with --sleep --apply: allow retiring them",
      type: "boolean",
    },
    from: {
      description: "With --import: read Claude Code's auto memory from this directory instead of looking it up",
      type: "string",
    },
    ifDue: {
      default: false,
      description: "With --sleep: run the pass only when sleep is due, otherwise say that nothing is due",
      type: "boolean",
    },
    import: {
      default: false,
      description: "Read Claude Code's auto memory for this repository and print the files to judge; writes nothing",
      type: "boolean",
    },
    kind: {
      description:
        "With the list or --search: only these kinds, separated by commas (fact, decision, constraint, pattern, gotcha)",
      type: "string",
    },
    notes: {
      default: false,
      description: "List the tasks with counts of their notes, answers and entries, or show task <task>'s in full",
      type: "boolean",
    },
    path: {
      description:
        "With the list or --search: only entries whose scope covers these paths or globs, separated by commas",
      type: "string",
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
      description: "Consolidate memory: prune journals, archive exact duplicates, decay and enforce the budget",
      type: "boolean",
    },
    snapshot: { default: false, description: "Save the plan and context pack of a task", type: "boolean" },
    snapshots: {
      default: false,
      description: "List saved snapshots and restores, or show snapshot <id>",
      type: "boolean",
    },
    supersededBy: {
      description: "With --archive: the active committed entry that replaces it, recorded as its supersededBy",
      type: "string",
    },
    task: {
      description:
        "With the list or --search: only entries learned in this task; with --snapshot or a bare --snapshots: the task (default: the active task)",
      type: "string",
    },
    tier: { description: "With the list or --search: only committed or only local entries", type: "string" },
    unarchive: {
      default: false,
      description: "Give an archived entry back, byte for byte when the sleep ledger holds its original",
      type: "boolean",
    },
    undo: {
      default: false,
      description:
        "With --sleep: undo a sleep ledger entry (default: the latest pass or --apply that changed knowledge); with --import: undo an import",
      type: "boolean",
    },
  }),
  description:
    "Search, show, filter and archive knowledge, browse memory, read task notes, save and show snapshots, run the sleep pass and import Claude Code's auto memory",
  examples: [
    "ari memory",
    "ari memory --browse",
    "ari memory --kind constraint,decision --path src/profile.ts",
    "ari memory --search profile resolution",
    "ari memory --notes",
    "ari memory --notes add-profile-inheritance",
    "ari memory build-uses-bun",
    'ari memory --snapshot --reason "Before the design review"',
    "ari memory --snapshots",
    "ari memory --snapshots 20261202T101530123Z --json",
    "ari memory --sleep --dry-run",
    "ari memory --sleep --undo",
    "ari memory --import",
    "ari memory --import --apply /tmp/import-proposal.json",
  ],
  json: true,
  name: "memory",
  tier: "advanced",
  positionals: positionals({
    operands: {
      description: "Entry id, search words, task id, snapshot id or sleep ledger id, by mode",
      variadic: true,
    },
  }),
  run: async (ctx) => {
    const flags: MemoryFlags = ctx.args;
    const request = memoryRequest(flags, ctx.positionals.operands, { json: ctx.json });
    if (request.kind === "restore") requireOutsideRun("ari memory --restore");
    if (request.kind === "archive" && request.supersededBy !== undefined) {
      requireOutsideRun(LINK_COMMAND, SUPERSEDE_IN_RUN_HINT);
    }
    if (request.kind === "browse" && !canPrompt(ctx)) {
      throw new UsageError("ari memory --browse needs a terminal", BROWSE_TERMINAL_HINT);
    }
    await runRequest(ctx.output, await projectRoot(), request);
  },
});

async function runRequest(output: Output, root: string, request: MemoryRequest): Promise<void> {
  switch (request.kind) {
    case "list": {
      const files = needsFiles(request.filter) ? await repositoryFiles(root) : [];
      const options = { all: request.all, files, filter: request.filter };
      output.result(listEntries(root, await localDirectory(root), options), renderEntries);
      if (canPrompt(output)) process.stderr.write(`${BROWSE_POINTER}\n`);
      return;
    }
    case "show": {
      const { tasks } = await listTasks(root);
      output.result(showKnowledge(root, await localDirectory(root), request.id, tasks), renderEntry);
      return;
    }
    case "search": {
      const files = needsFiles(request.filter) ? await repositoryFiles(root) : [];
      const options = { all: request.all, files, filter: request.filter };
      output.result(searchKnowledge(root, await localDirectory(root), request.query, options), renderSearch);
      return;
    }
    case "notes":
      if (request.id === undefined) output.result(await taskNotesListing(root), renderNotesListing);
      else output.result(await taskNotes(root, request.id), renderTaskNotes);
      return;
    case "browse":
      output.result(await browseMemory(root));
      return;
    case "archive": {
      const options = { force: request.force, supersededBy: request.supersededBy };
      output.result(await archiveKnowledge(root, await localDirectory(root), request.id, options), renderArchived);
      return;
    }
    case "unarchive":
      output.result(await restoreKnowledge(root, await localDirectory(root), request.id), renderUnarchived);
      return;
    case "import":
      await runImport(output, root, request.request);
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
    output.result(dryRun ? await previewUndo(root, ledger) : warned(await undoSleep(root, ledger)), renderUndone);
    return;
  }
  if (apply !== undefined) {
    const file = resolve(process.cwd(), apply);
    output.result(
      dryRun ? await previewProposal(root, file, { force }) : warned(await applyProposal(root, file, { force })),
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

async function runImport(output: Output, root: string, request: ImportRequest): Promise<void> {
  const context = await importContext(root);
  switch (request.action) {
    case "candidates":
      output.result(importCandidates(context, request.from), renderCandidates);
      return;
    case "apply": {
      const file = resolve(process.cwd(), request.file);
      const options = { from: request.from };
      output.result(
        request.dryRun ? await previewImport(context, file, options) : await applyImport(context, file, options),
        renderImportApplied,
      );
      return;
    }
    case "undo":
      output.result(
        request.dryRun ? previewImportUndo(context, request.ledger) : await undoImport(context, request.ledger),
        renderImportUndone,
      );
      return;
  }
}

async function consolidate(root: string, dryRun: boolean): Promise<SleepReport | SleepPreview> {
  return dryRun ? previewSleep(root) : warned(await sleepPass(root));
}
