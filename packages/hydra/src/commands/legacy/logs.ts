import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { args, color, Exit, log, positionals, UsageError } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
import { warnProfilesDeprecated } from "../../legacy/deprecation";
import type { RunnerLogFile } from "../../providers";
import { createProvider, formatFileSize, pickLogFile, tailLines } from "../../providers";
import type { RunnerEntry } from "../../types";

const DEFAULT_TAIL_LINES = 100;

const LOG_TYPE_LABELS = { runner: "runner daemon log", worker: "job log" } as const;

export type LogsResult =
  | { directory: string; files: RunnerLogFile[]; runner: string }
  | { content: string; file: RunnerLogFile; runner: string }
  | { opened: string; runner: string };

export const legacyLogs = defineCommand({
  name: "logs",
  description: "Show recent runner logs",
  args: args({
    lines: { alias: "n", default: DEFAULT_TAIL_LINES, description: "Number of lines to show", type: "number" },
    list: { alias: "l", default: false, description: "List log files instead of showing one", type: "boolean" },
    open: { alias: "o", default: false, description: "Open the log file", type: "boolean" },
    runner: { alias: "r", default: false, description: "Show the runner log instead of a job log", type: "boolean" },
  }),
  positionals: positionals({ id: { description: "Runner ID" } }),
  json: true,
  examples: [
    "hydra legacy logs runner-1",
    "hydra legacy logs runner-1 --list",
    "hydra legacy logs runner-1 --runner -n 50",
  ],
  run: async (ctx) => {
    warnProfilesDeprecated();
    if (ctx.json && ctx.args.open) throw new UsageError("--open cannot be combined with --json");
    const entries = ctx.config.get("runners") ?? [];

    if (entries.length === 0) {
      throw new Exit("No runners found", "Run hydra legacy create to provision runners");
    }

    const entry = resolveEntry(ctx.positionals.id, entries);
    const profiles = ctx.config.get("profiles");
    const profile = Object.hasOwn(profiles, entry.profile) ? profiles[entry.profile] : undefined;

    if (!profile) {
      throw new Exit(
        `Profile "${entry.profile}" not found for runner "${entry.id}"`,
        "Run hydra legacy init to set it up",
      );
    }

    if (!existsSync(entry.directory)) {
      throw new Exit(
        `Runner directory not found: ${entry.directory}`,
        "Run hydra legacy create to provision this runner",
      );
    }

    const files = await createProvider(profile, ctx.config).logFiles(entry.id);
    if (files.length === 0) noLogs(entry.id);

    if (ctx.args.list) {
      ctx.output.result<LogsResult>({ directory: entry.directory, files, runner: entry.id }, () =>
        listText(entry, files),
      );
      return;
    }

    const file = selectFile(ctx.args.runner, entry, files);

    if (ctx.args.open) {
      await openFile(file);
      ctx.output.result<LogsResult>({ opened: file.path, runner: entry.id });
      return;
    }

    const content = tailLines(await readFile(file.path, "utf-8"), ctx.args.lines);
    log.info(
      [
        `${color.bold(entry.name)} ${color.dim(LOG_TYPE_LABELS[file.type])}`,
        color.dim(file.path),
        color.dim(`Last modified: ${file.mtime.toISOString()}`),
      ].join("\n"),
    );
    ctx.output.result<LogsResult>({ content, file, runner: entry.id }, () => content);
  },
});

function resolveEntry(id: string | undefined, entries: RunnerEntry[]): RunnerEntry {
  if (id) {
    const entry = entries.find((candidate) => candidate.id === id);
    if (!entry) {
      throw new Exit(`Runner "${id}" not found`, `Known runners: ${entries.map((e) => e.id).join(", ")}`);
    }
    return entry;
  }

  const single = entries[0];
  if (entries.length === 1 && single) return single;

  throw new UsageError(
    "Multiple runners found",
    `Pass a runner id: hydra legacy logs <id> (${entries.map((e) => e.id).join(", ")})`,
  );
}

function selectFile(runnerLog: boolean, entry: RunnerEntry, files: RunnerLogFile[]): RunnerLogFile {
  if (runnerLog) {
    const found = files.find((file) => file.type === "runner");
    if (!found) {
      throw new Exit(`No runner daemon logs found for "${entry.id}"`, "Start the runner first: hydra legacy start");
    }
    return found;
  }

  const picked = pickLogFile(files, "worker");
  if (!picked) noLogs(entry.id);
  if (picked.fallback) log.warn(color.yellow("No job (Worker) logs yet; showing the runner daemon log instead"));
  return picked.file;
}

function noLogs(id: string): never {
  throw new Exit(`No logs found for runner "${id}"`, "Logs appear once the runner has started; run hydra legacy start");
}

function listText(entry: RunnerEntry, files: RunnerLogFile[]): string {
  const lines = [`${color.bold(entry.name)} ${color.dim(entry.directory)}`];
  for (const file of files) {
    const type = file.type === "worker" ? color.green("worker") : color.blue("runner");
    lines.push(`  ${type} ${file.name} ${color.dim(`${file.mtime.toISOString()} · ${formatFileSize(file.size)}`)}`);
  }
  return lines.join("\n");
}

async function openFile(file: RunnerLogFile): Promise<void> {
  const [editor, ...editorArgs] = (process.env.EDITOR ?? "").split(" ").filter(Boolean);

  if (editor) {
    const proc = Bun.spawn([editor, ...editorArgs, file.path], {
      stderr: "inherit",
      stdin: "inherit",
      stdout: "inherit",
    });
    await proc.exited;
    return;
  }

  if (process.platform === "darwin") {
    await Bun.$`open ${file.path}`.quiet();
    return;
  }

  throw new Exit("No editor configured", "Set $EDITOR to open log files");
}
