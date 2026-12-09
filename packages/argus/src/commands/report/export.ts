import { args, type CommandContext, positionals, UsageError } from "@r5n/cli-core";
import { type CliState, defineCommand } from "../../define-command";
import { openSnapshot, selectedQueue, selectionArgs, writeHtml } from "./shared";

const PART_NUMBER = /^\d+$/;
const NO_CANDIDATES = "No unverified review candidates in this selection.";

const exportArgs = args({
  ...selectionArgs,
  html: {
    type: "boolean",
    default: false,
    description: "Write the standalone HTML viewer of every check instead; the argument is then its output path",
  },
});
const exportPositionals = positionals({
  target: {
    description:
      "Part number, starting at 1 (omit for every part); with --html, an unused output path (default <state>/reports/<timestamp>.html)",
  },
});

type ExportContext = CommandContext<CliState, typeof exportArgs, typeof exportPositionals>;
type HandoffPart = { number: number; text: string };

function partNumber(value: string): number {
  const number = Number(value);
  if (!PART_NUMBER.test(value) || !Number.isSafeInteger(number) || number < 1)
    throw new UsageError(
      "Part number must be a positive integer",
      "Use argus report export <number>, or --html <path>",
    );
  return number;
}

async function exportViewer(ctx: ExportContext): Promise<void> {
  if (ctx.args.queue !== undefined || ctx.args.includeVerified)
    throw new UsageError(
      "--html writes every check and takes neither --queue nor --include-verified",
      "Filter checks inside the viewer instead",
    );
  const { loaded, report, snapshots } = openSnapshot(ctx.args, "all-checks");
  const verdictFile = snapshots.saveTemplate(report, "all-checks");
  if (!ctx.json) console.error(`Verdict template: ${verdictFile}`);
  const path = await writeHtml(report, loaded.stateDir, ctx.positionals.target);
  ctx.output.result({ path, verdictFile }, () => `Report: ${path}`);
}

export const reportExport = defineCommand({
  name: "export",
  description: "Print the LLM handoff of a saved snapshot (every part or one), or write its HTML viewer with --html",
  args: exportArgs,
  positionals: exportPositionals,
  json: true,
  examples: [
    "argus report export",
    "argus report export 2 --queue findings --snapshot <snapshot-id>",
    "argus report export --json",
    "argus report export --html review.html",
  ],
  run: async (ctx) => {
    if (ctx.args.html) return exportViewer(ctx);
    const number = ctx.positionals.target === undefined ? undefined : partNumber(ctx.positionals.target);
    const queue = selectedQueue(ctx.args.queue);
    const { report, catalogue } = openSnapshot(ctx.args);
    const batches = catalogue.batches(queue).length;
    const parts: HandoffPart[] =
      number === undefined
        ? catalogue.parts(queue).map((text, index) => ({ number: index + 1, text }))
        : [{ number, text: catalogue.part(number, queue) }];
    ctx.output.result({ snapshotId: report.snapshotId, batches, parts }, (document) =>
      document.parts.length ? document.parts.map((part) => part.text).join("\n\n") : NO_CANDIDATES,
    );
  },
});
