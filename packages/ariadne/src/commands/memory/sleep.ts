import { resolve } from "node:path";
import { args, positionals, UsageError } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
import { previewSleep, readSleepFacts, sleep as sleepPass } from "../../services/sleep";
import { applyProposal, previewProposal } from "../../services/sleep-apply";
import { sleepDue } from "../../services/sleep-due";
import { previewUndo, undoSleep } from "../../services/sleep-undo";
import { projectRoot } from "../shared";
import { type DueResult, renderApplied, renderDue, renderReport, renderUndone } from "./sleep-render";

type SleepArgs = { apply?: string; dryRun: boolean; force: boolean; ifDue: boolean; undo: boolean };

export const sleep = defineCommand({
  name: "sleep",
  description: "Consolidate memory: prune journals, archive duplicates, decay and enforce the budget",
  args: args({
    apply: { description: "Apply a validated JSON proposal of merges, promotions and archives", type: "string" },
    dryRun: {
      default: false,
      description: "Show what would change, with a diff of each entry, and write nothing",
      type: "boolean",
    },
    force: {
      default: false,
      description: "With --apply, allow retiring constraint and decision entries and entries that recent tasks used",
      type: "boolean",
    },
    ifDue: {
      default: false,
      description: "Run the pass only when sleep is due, otherwise say that nothing is due",
      type: "boolean",
    },
    undo: {
      default: false,
      description: "Undo a sleep ledger entry (the id is the argument; default: the latest that changed knowledge)",
      type: "boolean",
    },
  }),
  positionals: positionals({ id: { description: "With --undo, the sleep ledger entry to undo" } }),
  json: true,
  examples: [
    "ari sleep",
    "ari sleep --json",
    "ari sleep --if-due",
    "ari sleep --dry-run",
    "ari sleep --apply proposal.json --dry-run",
    "ari sleep --apply proposal.json",
    "ari sleep --undo",
  ],
  run: async (ctx) => {
    const { apply, dryRun, force, ifDue, undo } = ctx.args;
    const { id } = ctx.positionals;
    requireCompatible({ apply, dryRun, force, ifDue, undo }, id);
    const root = await projectRoot();
    if (undo) {
      ctx.output.result(dryRun ? await previewUndo(root, id) : await undoSleep(root, id), renderUndone);
      return;
    }
    if (apply !== undefined) {
      const file = resolve(process.cwd(), apply);
      const applied = dryRun ? previewProposal(root, file, { force }) : await applyProposal(root, file, { force });
      ctx.output.result(applied, renderApplied);
      return;
    }
    if (ifDue) {
      const due = sleepDue(await readSleepFacts(root));
      const report = due.due ? await consolidate(root, dryRun) : null;
      const result: DueResult = { due, sleep: report };
      ctx.output.result(result, renderDue);
      return;
    }
    ctx.output.result(await consolidate(root, dryRun), renderReport);
  },
});

function consolidate(root: string, dryRun: boolean): ReturnType<typeof previewSleep> | ReturnType<typeof sleepPass> {
  return dryRun ? previewSleep(root) : sleepPass(root);
}

function requireCompatible(options: SleepArgs, id: string | undefined): void {
  const { apply, force, ifDue, undo } = options;
  if (id !== undefined && !undo) throw new UsageError("A ledger id needs --undo", `Run 'ari sleep --undo ${id}'`);
  if (undo) {
    const clashing = [apply === undefined ? "" : "--apply", force ? "--force" : "", ifDue ? "--if-due" : ""].filter(
      (flag) => flag.length > 0,
    );
    if (clashing.length > 0) {
      throw new UsageError(`--undo cannot be combined with ${clashing.join(" or ")}`, "Run 'ari sleep --undo [<id>]'");
    }
    return;
  }
  if (apply !== undefined && ifDue) throw new UsageError("--if-due cannot be combined with --apply", "Run one of them");
  if (force && apply === undefined) {
    throw new UsageError("--force applies only with --apply", "Run 'ari sleep --apply <file> --force'");
  }
}
