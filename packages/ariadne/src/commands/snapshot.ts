import { args, positionals } from "@r5n/cli-core";
import { defineCommand } from "../define-command";
import { listSnapshots, showSnapshot } from "../services/snapshots/query";
import { restoreSnapshot } from "../services/snapshots/restore";
import { saveSnapshot } from "../services/snapshots/save";
import { optionalText, projectRoot } from "./shared";
import { renderListing, renderRestore, renderSave, renderView } from "./snapshot-render";

const TASK_ARGUMENT = { description: "Task id (default: the active task)", type: "string" } as const;

const snapshotList = defineCommand({
  args: args({ task: { description: "Only the entries of this task", type: "string" } }),
  description: "List saved snapshots and restores, oldest first",
  examples: ["ari snapshot list", "ari snapshot list --task add-profile-inheritance --json"],
  json: true,
  name: "list",
  run: async (ctx) => {
    ctx.output.result(await listSnapshots(await projectRoot(), { task: ctx.args.task }), renderListing);
  },
});

const snapshotShow = defineCommand({
  description: "Print a snapshot's plan summary and the context pack it saved",
  examples: ["ari snapshot show 20261202T101530123Z --json"],
  json: true,
  name: "show",
  positionals: positionals({ id: { description: "Snapshot id, as 'ari snapshot list' prints it", required: true } }),
  run: async (ctx) => {
    ctx.output.result(await showSnapshot(await projectRoot(), ctx.positionals.id), renderView);
  },
});

const snapshotRestore = defineCommand({
  args: args({
    dryRun: { default: false, description: "Show what would be written and write nothing", type: "boolean" },
  }),
  description: "Write a snapshot's design files back byte for byte and print its saved context pack",
  examples: ["ari snapshot restore 20261202T101530123Z --dry-run", "ari snapshot restore 20261202T101530123Z"],
  json: true,
  name: "restore",
  positionals: positionals({ id: { description: "Snapshot id, as 'ari snapshot list' prints it", required: true } }),
  run: async (ctx) => {
    const report = await restoreSnapshot(await projectRoot(), ctx.positionals.id, { dryRun: ctx.args.dryRun });
    ctx.output.result(report, renderRestore);
  },
});

export const snapshot = defineCommand({
  args: args({ reason: { description: "Why the snapshot is taken", type: "string" }, task: TASK_ARGUMENT }),
  description: "Save the plan and context pack of a task, and list, show and restore saved ones",
  examples: ["ari snapshot", 'ari snapshot --reason "Before the design review"', "ari snapshot list"],
  json: true,
  name: "snapshot",
  run: async (ctx) => {
    const saved = await saveSnapshot(await projectRoot(), {
      reason: optionalText(ctx.args.reason, "--reason"),
      task: ctx.args.task,
    });
    ctx.output.result(saved, renderSave);
  },
  subcommands: [snapshotList, snapshotShow, snapshotRestore],
});
