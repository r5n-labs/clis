import { args, Exit } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
import { positiveInteger } from "../options";
import { openSnapshot, selectedQueue, selectionArgs } from "./shared";

const PAGE_SIZE = 50;

export const reportList = defineCommand({
  name: "list",
  description: "List review candidates without source evidence",
  args: args({
    ...selectionArgs,
    page: { type: "number", default: 1, description: "Page number (50 checks per page)" },
  }),
  json: true,
  examples: ["argus report list --queue findings", "argus report list --page 2 --json"],
  run: async (ctx) => {
    const page = positiveInteger(ctx.args.page, "--page");
    const queue = selectedQueue(ctx.args.queue);
    const { report, catalogue } = openSnapshot(ctx.args);
    const items = catalogue.candidates(queue);
    const pages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
    if (page > pages) throw new Exit(`There are ${pages} pages`);
    const entries = items.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((item) => catalogue.entry(item));
    ctx.output.result({ snapshotId: report.snapshotId, page, pages, total: items.length, entries }, () =>
      [
        `Snapshot: ${report.snapshotId}`,
        `${items.length} candidates · page ${page}/${pages}`,
        ...entries.map(
          (item) =>
            `${item.reviewId}  [${item.queue}] ${item.path}:${item.line}  ${item.target} · ${item.question}: ${item.answer}`,
        ),
      ].join("\n"),
    );
  },
});
