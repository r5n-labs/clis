import { UsageError } from "@r5n/cli-core";
import { type EntryFilter, isTier, NO_FILTER } from "../../domain/entry-filter";
import { globProblem } from "../../domain/glob";
import { KNOWLEDGE_KINDS } from "../../domain/knowledge";
import { isLocalId } from "../../domain/quote";
import type { KnowledgeKind } from "../../domain/types";
import { isKnowledgeKind, splitGlobList } from "../../services/knowledge";
import { isTaskId } from "../../services/store";
import { optionalText } from "../shared";

export type MemoryFlags = {
  all: boolean;
  apply?: string;
  archive: boolean;
  browse: boolean;
  dryRun: boolean;
  force: boolean;
  from?: string;
  ifDue: boolean;
  import: boolean;
  kind?: string;
  notes: boolean;
  path?: string;
  reason?: string;
  restore: boolean;
  search: boolean;
  sleep: boolean;
  snapshot: boolean;
  snapshots: boolean;
  supersededBy?: string;
  task?: string;
  tier?: string;
  unarchive: boolean;
  undo: boolean;
};

export type SleepRequest = { apply?: string; dryRun: boolean; force: boolean; ifDue: boolean; undo: boolean };
export type ImportRequest =
  | { action: "candidates"; from?: string }
  | { action: "apply"; file: string; from?: string; dryRun: boolean }
  | { action: "undo"; ledger?: string; dryRun: boolean };

export type MemoryRequest =
  | { kind: "list"; all: boolean; filter: EntryFilter }
  | { kind: "show"; id: string }
  | { kind: "search"; query: string; all: boolean; filter: EntryFilter }
  | { kind: "notes"; id?: string }
  | { kind: "browse" }
  | { kind: "archive"; id: string; force: boolean; supersededBy?: string }
  | { kind: "unarchive"; id: string }
  | { kind: "snapshot"; reason?: string; task?: string }
  | { kind: "snapshots"; task?: string }
  | { kind: "snapshot-view"; id: string }
  | { kind: "restore"; id: string; dryRun: boolean }
  | { kind: "sleep"; options: SleepRequest; ledger?: string }
  | { kind: "import"; request: ImportRequest };

type Mode =
  | "search"
  | "archive"
  | "unarchive"
  | "snapshot"
  | "snapshots"
  | "restore"
  | "sleep"
  | "import"
  | "notes"
  | "browse";

const MODES: readonly Mode[] = [
  "search",
  "archive",
  "unarchive",
  "snapshot",
  "snapshots",
  "restore",
  "sleep",
  "import",
  "notes",
  "browse",
];
const FILTER_OPTIONS = ["kind", "path", "tier"] as const;
const BROWSE_OTHER_OPTIONS = [
  "all",
  "apply",
  "dryRun",
  "force",
  "from",
  "ifDue",
  "kind",
  "path",
  "reason",
  "supersededBy",
  "task",
  "tier",
  "undo",
] as const;
const LIST_SEPARATOR = ",";
export const BROWSE_TERMINAL_HINT =
  "Without a terminal, read memory with 'ari memory', 'ari memory <id>', 'ari memory --search <words>', 'ari memory --notes [<task>]' or 'ari memory --snapshots [<id>]'.";
const WORD_SEPARATOR = " ";
const FORMS: Readonly<Record<Mode | "list" | "show", string>> = {
  archive: "ari memory <id> --archive [--force] [--superseded-by <id>]",
  import:
    "ari memory --import [--from <dir>], ari memory --import --apply <file> [--from <dir>] [--dry-run] or ari memory --import --undo [<ledger-id>] [--dry-run]",
  browse: "ari memory --browse",
  list: "ari memory [--all] [--kind <kinds>] [--task <id>] [--path <globs>] [--tier <tier>]",
  notes: "ari memory --notes [<task>]",
  restore: "ari memory --restore <snapshot-id> [--dry-run]",
  search: "ari memory --search <words...> [--all] [--kind <kinds>] [--task <id>] [--path <globs>] [--tier <tier>]",
  show: "ari memory <id>",
  sleep: "ari memory --sleep [--dry-run] [--if-due | --apply <file> [--force] | --undo [<ledger-id>]]",
  snapshot: 'ari memory --snapshot [--reason "<why>"] [--task <id>]',
  snapshots: "ari memory --snapshots [--task <id>] or ari memory --snapshots <snapshot-id>",
  unarchive: "ari memory <id> --unarchive",
};

export function memoryRequest(
  flags: MemoryFlags,
  operands: readonly string[],
  options: { json: boolean } = { json: false },
): MemoryRequest {
  const mode = singleMode(flags);
  if (mode === "browse") return browseRequest(flags, operands, options.json);
  if (mode === "notes" && operands.length > 1) {
    throw new UsageError(
      "ari memory --notes takes at most one task id",
      "Run 'ari memory --notes' to list the tasks or 'ari memory --notes <task>' for one task.",
    );
  }
  const filter = filterRequest(flags, mode, operands);
  if (flags.from !== undefined && mode !== "import") {
    throw new UsageError("--from applies only with --import", "Run 'ari memory --import --from <dir>'");
  }
  if (flags.supersededBy !== undefined && mode !== "archive") {
    throw usage("--superseded-by applies only with --archive", "archive");
  }
  if (mode === "import") return importRequest(flags, operands);
  requireDependentOptions(flags, mode, operands);
  switch (mode) {
    case null:
      return entryRequest(flags, operands, filter);
    case "search":
      if (operands.length === 0) throw usage("--search needs at least one word", "search");
      return { all: flags.all, filter, kind: "search", query: operands.join(WORD_SEPARATOR) };
    case "notes":
      return { id: operands[0], kind: "notes" };
    case "archive":
      return archiveRequest(flags, oneOperand(operands, mode, "an entry id"));
    case "unarchive":
      return { id: oneOperand(operands, mode, "an entry id"), kind: "unarchive" };
    case "snapshot":
      return snapshotRequest(flags, operands);
    case "snapshots":
      return snapshotsRequest(flags, operands);
    case "restore":
      return { dryRun: flags.dryRun, id: oneOperand(operands, mode, "a snapshot id"), kind: "restore" };
    case "sleep":
      return sleepRequest(flags, operands);
  }
}

function singleMode(flags: MemoryFlags): Mode | null {
  const given = MODES.filter((mode) => flags[mode]);
  const [first, second] = given;
  if (first === undefined) return null;
  if (second === undefined) return first;
  throw new UsageError(
    `--${first} and --${second} exclude each other`,
    `Pass at most one mode, as in '${FORMS[first]}' or '${FORMS[second]}'`,
  );
}

function requireDependentOptions(flags: MemoryFlags, mode: Mode | null, operands: readonly string[]): void {
  if (flags.all && !(mode === "search" || (mode === null && operands.length === 0))) {
    throw usage("--all applies only to the list of entries and to --search", mode === null ? "list" : "search");
  }
  if (flags.force && !(mode === "archive" || (mode === "sleep" && flags.apply !== undefined))) {
    const hint =
      mode === "sleep"
        ? "Run 'ari memory --sleep --apply <file> --force'"
        : `Run '${FORMS.archive}', or 'ari memory --sleep --apply <file> --force'`;
    throw new UsageError("--force applies only with --archive or --sleep --apply", hint);
  }
  if (flags.reason !== undefined && mode !== "snapshot") {
    const near = mode === "snapshots" ? "; --snapshots lists or shows snapshots, --snapshot saves one" : "";
    throw usage(`--reason applies only with --snapshot${near}`, "snapshot");
  }
  if (flags.task !== undefined && !(takesTaskFilter(mode, operands) || takesSnapshotTask(mode, operands))) {
    throw taskUsage();
  }
  if (flags.dryRun && !(mode === "restore" || mode === "sleep")) {
    throw new UsageError(
      "--dry-run applies only with --restore, --sleep, --import --apply or --import --undo",
      `Run '${FORMS.restore}', 'ari memory --sleep --dry-run' or 'ari memory --import --apply <file> --dry-run'`,
    );
  }
  if (mode === "sleep") return;
  if (flags.ifDue) throw usage("--if-due applies only with --sleep", "sleep");
  const ledgerFlag = flags.apply !== undefined ? "--apply" : flags.undo ? "--undo" : null;
  if (ledgerFlag !== null) {
    throw new UsageError(
      `${ledgerFlag} applies only with --sleep or --import`,
      `Run '${FORMS.sleep}' or '${FORMS.import}'`,
    );
  }
}

function browseRequest(flags: MemoryFlags, operands: readonly string[], json: boolean): MemoryRequest {
  if (json) throw new UsageError("ari memory --browse cannot be combined with --json", BROWSE_TERMINAL_HINT);
  const other = BROWSE_OTHER_OPTIONS.some((option) => flags[option] !== undefined && flags[option] !== false);
  if (operands.length > 0 || other) {
    throw new UsageError(
      "ari memory --browse takes no operand or other option",
      "Open it with 'ari memory --browse' and filter inside it, or pass the filters to 'ari memory' without --browse.",
    );
  }
  return { kind: "browse" };
}

function filterRequest(flags: MemoryFlags, mode: Mode | null, operands: readonly string[]): EntryFilter {
  const given = FILTER_OPTIONS.some((option) => flags[option] !== undefined);
  if (given && !takesTaskFilter(mode, operands)) {
    throw new UsageError(
      "--kind, --path and --tier filter only the list and --search",
      "Run 'ari memory --kind <kinds> --task <id> --path <globs>' or add them to 'ari memory --search <words>'.",
    );
  }
  if (!takesTaskFilter(mode, operands)) return NO_FILTER;
  return {
    kinds: flags.kind === undefined ? [] : kindsOf(flags.kind),
    paths: flags.path === undefined ? [] : parsePaths(flags.path),
    task: flags.task === undefined ? null : taskOf(flags.task),
    tier: flags.tier === undefined ? null : tierOf(flags.tier),
  };
}

function takesTaskFilter(mode: Mode | null, operands: readonly string[]): boolean {
  return mode === "search" || (mode === null && operands.length === 0);
}

function takesSnapshotTask(mode: Mode | null, operands: readonly string[]): boolean {
  return mode === "snapshot" || (mode === "snapshots" && operands.length === 0);
}

function kindsOf(value: string): KnowledgeKind[] {
  return value.split(LIST_SEPARATOR).map((part) => {
    const kind = part.trim();
    if (isKnowledgeKind(kind)) return kind;
    throw new UsageError(
      `Unknown kind "${kind}" in --kind`,
      `Use one or more of ${KNOWLEDGE_KINDS.slice(0, -1).join(", ")} and ${KNOWLEDGE_KINDS.at(-1)}, separated by commas.`,
    );
  });
}

export function parsePaths(value: string): string[] {
  const globs = splitGlobList(value);
  const problems = globs.length === 0 ? ["it names no path"] : globs.flatMap((glob) => problemOf(glob));
  const [problem] = problems;
  if (problem === undefined) return globs;
  throw new UsageError(
    `--path holds an invalid glob: ${problem}`,
    "Pass paths or globs separated by commas, for example 'src/**,docs/*.md'.",
  );
}

function problemOf(glob: string): string[] {
  const problem = globProblem(glob);
  return problem === null ? [] : [`"${glob}" ${problem}`];
}

function taskOf(value: string): string {
  if (isTaskId(value)) return value;
  throw new UsageError(
    `--task needs a task id, not "${value}"`,
    "Task ids are lower-case words joined by hyphens; run 'ari task'.",
  );
}

function tierOf(value: string): EntryFilter["tier"] {
  if (isTier(value)) return value;
  throw new UsageError(`Unknown tier "${value}" in --tier`, "Use committed or local; leave --tier out for both.");
}

function taskUsage(): UsageError {
  return new UsageError(
    "--task applies only to the list, --search, --snapshot and a bare --snapshots",
    "Run 'ari memory --task <id>', 'ari memory --search <words> --task <id>' or 'ari memory --snapshots --task <id>'",
  );
}

function entryRequest(flags: MemoryFlags, operands: readonly string[], filter: EntryFilter): MemoryRequest {
  const [id, second] = operands;
  if (id === undefined) return { all: flags.all, filter, kind: "list" };
  if (second === undefined) return { id, kind: "show" };
  throw new UsageError(
    `ari memory shows one entry, but got ${operands.length} words`,
    `Run '${FORMS.search}' to search, or '${FORMS.show}' to show one entry`,
  );
}

function archiveRequest(flags: MemoryFlags, id: string): MemoryRequest {
  const supersededBy = optionalText(flags.supersededBy, "--superseded-by");
  if (supersededBy === undefined) return { force: flags.force, id, kind: "archive" };
  if (supersededBy === id) throw usage("--superseded-by names the entry that it archives", "archive");
  const local = [id, supersededBy].find(isLocalId);
  if (local !== undefined) {
    throw usage(`--superseded-by links committed entries only, but "${local}" is a local entry`, "archive");
  }
  return { force: flags.force, id, kind: "archive", supersededBy };
}

function snapshotRequest(flags: MemoryFlags, operands: readonly string[]): MemoryRequest {
  const [id] = operands;
  if (id !== undefined) {
    throw new UsageError(
      "--snapshot saves a new snapshot and takes no id",
      `Run 'ari memory --snapshots ${id}' to show snapshot ${id}`,
    );
  }
  if (flags.reason !== undefined && flags.reason.trim().length === 0) {
    throw usage("--reason must not be empty", "snapshot");
  }
  return { kind: "snapshot", reason: flags.reason, task: flags.task };
}

function snapshotsRequest(flags: MemoryFlags, operands: readonly string[]): MemoryRequest {
  const [id, second] = operands;
  if (second !== undefined) throw usage("--snapshots shows at most one snapshot", "snapshots");
  return id === undefined ? { kind: "snapshots", task: flags.task } : { id, kind: "snapshot-view" };
}

function sleepRequest(flags: MemoryFlags, operands: readonly string[]): MemoryRequest {
  const { apply, dryRun, force, ifDue, undo } = flags;
  const [ledger, second] = operands;
  if (second !== undefined) throw usage("--sleep takes at most one ledger id, with --undo", "sleep");
  if (ledger !== undefined && !undo) {
    throw new UsageError("A ledger id needs --undo", `Run 'ari memory --sleep --undo ${ledger}'`);
  }
  if (undo) {
    const clashing = [apply === undefined ? "" : "--apply", force ? "--force" : "", ifDue ? "--if-due" : ""].filter(
      (flag) => flag.length > 0,
    );
    if (clashing.length > 0) {
      throw new UsageError(
        `--undo cannot be combined with ${clashing.join(" or ")}`,
        "Run 'ari memory --sleep --undo [<ledger-id>]'",
      );
    }
  }
  if (apply !== undefined && ifDue) {
    throw new UsageError(
      "--if-due cannot be combined with --apply",
      "Run 'ari memory --sleep --if-due' or --apply alone",
    );
  }
  if (apply !== undefined && apply.trim().length === 0) throw usage("--apply needs a proposal file", "sleep");
  return { kind: "sleep", ledger, options: { apply, dryRun, force, ifDue, undo } };
}

function importRequest(flags: MemoryFlags, operands: readonly string[]): MemoryRequest {
  requireCommonOptions(flags);
  const { apply, dryRun, from, undo } = flags;
  const clashing = [flags.force ? "--force" : "", flags.all ? "--all" : "", flags.ifDue ? "--if-due" : ""].filter(
    (flag) => flag.length > 0,
  );
  if (clashing.length > 0) {
    throw new UsageError(`${clashing.join(" and ")} never apply with --import`, `Run '${FORMS.import}'`);
  }
  if (apply !== undefined && undo) {
    throw new UsageError(
      "--apply and --undo exclude each other",
      "Run 'ari memory --import --apply <file>' or 'ari memory --import --undo [<ledger-id>]'",
    );
  }
  const [ledger, second] = operands;
  if (undo) {
    if (from !== undefined) {
      throw new UsageError(
        "--from names where Claude Code's memory is; an undo reads only ari's ledger",
        "Run 'ari memory --import --undo [<ledger-id>]'",
      );
    }
    if (second !== undefined) {
      throw new UsageError(
        "--import --undo takes at most one ledger id",
        "Run 'ari memory --import --undo [<ledger-id>]'",
      );
    }
    return { kind: "import", request: { action: "undo", dryRun, ledger } };
  }
  if (ledger !== undefined) {
    throw new UsageError(
      "--import takes a ledger id only with --undo",
      `Run 'ari memory --import --undo ${ledger}', or 'ari memory --import' without operands`,
    );
  }
  if (apply !== undefined) {
    if (apply.trim().length === 0) throw usage("--apply needs a proposal file", "import");
    return { kind: "import", request: { action: "apply", dryRun, file: apply, from } };
  }
  if (dryRun) {
    throw new UsageError(
      "--dry-run applies to --import only with --apply or --undo; a bare --import writes nothing",
      "Run 'ari memory --import --apply <file> --dry-run' or 'ari memory --import --undo --dry-run'",
    );
  }
  return { kind: "import", request: { action: "candidates", from } };
}

function requireCommonOptions(flags: MemoryFlags): void {
  if (flags.reason !== undefined) throw usage("--reason applies only with --snapshot", "snapshot");
  if (flags.task !== undefined) throw taskUsage();
}

function oneOperand(operands: readonly string[], mode: Mode, what: string): string {
  const [id, second] = operands;
  if (id !== undefined && second === undefined) return id;
  throw usage(`--${mode} needs exactly one ${what.replace(/^an? /, "")}`, mode);
}

function usage(message: string, form: keyof typeof FORMS): UsageError {
  return new UsageError(message, `Run '${FORMS[form]}'`);
}
