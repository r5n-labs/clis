import type { SetupChange, SetupChanges } from "../services/setup/changes";
import { escapedText } from "../services/setup/escape";

export type SetupReport = SetupChanges & { exitCode: number };

const MAX_LISTED_PER_WATCH = 50;
const MAX_LISTED_PLACES = 8;
const WATCHED =
  ".ari/, the agent settings, skills, commands and instructions, .mcp.json, the git hooks, .git/config or .git/info";

export function renderSetupReport(report: SetupReport): string {
  const total = report.uncompared.reduce((sum, { count }) => sum + count, 0);
  const unchanged = report.changes.length === 0 && total === 0 && report.complete;
  return [
    `Claude Code exited with code ${report.exitCode}`,
    ...listedRows(report.changes),
    ...report.notes.map((note) => `note: ${note}`),
    ...report.problems.map((problem) => `warning: ${problem}`),
    ...(total > 0 ? uncomparedLines(report, total) : []),
    ...(unchanged ? [`No change in ${WATCHED}`] : []),
    ...(report.changes.length > 0
      ? ["Review what changed and commit it: 'ari start' refuses a dirty working tree"]
      : []),
  ].join("\n");
}

function listedRows(changes: readonly SetupChange[]): string[] {
  const groups = new Map<string, string[]>();
  for (const { text, watch } of changes) groups.set(watch, [...(groups.get(watch) ?? []), text]);
  return [...groups].flatMap(([watch, rows]) => [
    ...rows.slice(0, MAX_LISTED_PER_WATCH),
    ...(rows.length > MAX_LISTED_PER_WATCH
      ? [`and ${rows.length - MAX_LISTED_PER_WATCH} more changes under ${escapedText(watch)}`]
      : []),
  ]);
}

function uncomparedLines({ uncompared }: SetupReport, total: number): string[] {
  const places = uncompared.slice(0, MAX_LISTED_PLACES).map(({ count, where }) => `${escapedText(where)} (${count})`);
  const rest = uncompared.length - MAX_LISTED_PLACES;
  return [
    `${total} ${total === 1 ? "path was" : "paths were"} not compared, so the list may be incomplete`,
    `not compared in: ${places.join(", ")}${rest > 0 ? ` and ${rest} more places` : ""}`,
  ];
}
