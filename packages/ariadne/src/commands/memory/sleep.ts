import { resolve } from "node:path";
import { args, UsageError } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
import { previewSleep, sleep as sleepPass } from "../../services/sleep";
import { applyProposal, previewProposal } from "../../services/sleep-apply";
import { projectRoot } from "../shared";
import { renderApplied, renderReport } from "./sleep-render";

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
  }),
  json: true,
  examples: [
    "ari sleep",
    "ari sleep --json",
    "ari sleep --dry-run",
    "ari sleep --apply proposal.json --dry-run",
    "ari sleep --apply proposal.json",
  ],
  run: async (ctx) => {
    const root = await projectRoot();
    const { apply, dryRun, force } = ctx.args;
    if (apply === undefined) {
      if (force) throw new UsageError("--force applies only with --apply", "Run 'ari sleep --apply <file> --force'");
      ctx.output.result(dryRun ? await previewSleep(root) : await sleepPass(root), renderReport);
      return;
    }
    const file = resolve(process.cwd(), apply);
    const applied = dryRun ? previewProposal(root, file, { force }) : await applyProposal(root, file, { force });
    ctx.output.result(applied, renderApplied);
  },
});
