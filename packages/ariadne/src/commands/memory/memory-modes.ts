import { UsageError } from "@r5n/cli-core";

export type MemoryFlags = {
  all: boolean;
  apply?: string;
  archive: boolean;
  dryRun: boolean;
  force: boolean;
  ifDue: boolean;
  reason?: string;
  restore: boolean;
  search: boolean;
  sleep: boolean;
  snapshot: boolean;
  snapshots: boolean;
  task?: string;
  unarchive: boolean;
  undo: boolean;
};

export type SleepRequest = { apply?: string; dryRun: boolean; force: boolean; ifDue: boolean; undo: boolean };

export type MemoryRequest =
  | { kind: "list"; all: boolean }
  | { kind: "show"; id: string }
  | { kind: "search"; query: string; all: boolean }
  | { kind: "archive"; id: string; force: boolean }
  | { kind: "unarchive"; id: string }
  | { kind: "snapshot"; reason?: string; task?: string }
  | { kind: "snapshots"; task?: string }
  | { kind: "snapshot-view"; id: string }
  | { kind: "restore"; id: string; dryRun: boolean }
  | { kind: "sleep"; options: SleepRequest; ledger?: string };

type Mode = "search" | "archive" | "unarchive" | "snapshot" | "snapshots" | "restore" | "sleep";

const MODES: readonly Mode[] = ["search", "archive", "unarchive", "snapshot", "snapshots", "restore", "sleep"];
const WORD_SEPARATOR = " ";
const FORMS: Readonly<Record<Mode | "list" | "show", string>> = {
  archive: "ari memory <id> --archive [--force]",
  list: "ari memory [--all]",
  restore: "ari memory --restore <snapshot-id> [--dry-run]",
  search: "ari memory --search <words...> [--all]",
  show: "ari memory <id>",
  sleep: "ari memory --sleep [--dry-run] [--if-due | --apply <file> [--force] | --undo [<ledger-id>]]",
  snapshot: 'ari memory --snapshot [--reason "<why>"] [--task <id>]',
  snapshots: "ari memory --snapshots [--task <id>] or ari memory --snapshots <snapshot-id>",
  unarchive: "ari memory <id> --unarchive",
};

export function memoryRequest(flags: MemoryFlags, operands: readonly string[]): MemoryRequest {
  const mode = singleMode(flags);
  requireDependentOptions(flags, mode, operands);
  switch (mode) {
    case null:
      return entryRequest(flags, operands);
    case "search":
      if (operands.length === 0) throw usage("--search needs at least one word", "search");
      return { all: flags.all, kind: "search", query: operands.join(WORD_SEPARATOR) };
    case "archive":
      return { force: flags.force, id: oneOperand(operands, mode, "an entry id"), kind: "archive" };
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
  if (flags.task !== undefined && !(mode === "snapshot" || (mode === "snapshots" && operands.length === 0))) {
    throw new UsageError(
      "--task applies only with --snapshot or a bare --snapshots",
      `Run '${FORMS.snapshot}' or 'ari memory --snapshots --task <id>'`,
    );
  }
  if (flags.dryRun && !(mode === "restore" || mode === "sleep")) {
    throw new UsageError(
      "--dry-run applies only with --restore or --sleep",
      `Run '${FORMS.restore}' or 'ari memory --sleep --dry-run'`,
    );
  }
  const sleepOnly = flags.ifDue ? "--if-due" : flags.apply !== undefined ? "--apply" : flags.undo ? "--undo" : null;
  if (sleepOnly !== null && mode !== "sleep") throw usage(`${sleepOnly} applies only with --sleep`, "sleep");
}

function entryRequest(flags: MemoryFlags, operands: readonly string[]): MemoryRequest {
  const [id, second] = operands;
  if (id === undefined) return { all: flags.all, kind: "list" };
  if (second === undefined) return { id, kind: "show" };
  throw new UsageError(
    `ari memory shows one entry, but got ${operands.length} words`,
    `Run '${FORMS.search}' to search, or '${FORMS.show}' to show one entry`,
  );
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

function oneOperand(operands: readonly string[], mode: Mode, what: string): string {
  const [id, second] = operands;
  if (id !== undefined && second === undefined) return id;
  throw usage(`--${mode} needs exactly one ${what.replace(/^an? /, "")}`, mode);
}

function usage(message: string, form: keyof typeof FORMS): UsageError {
  return new UsageError(message, `Run '${FORMS[form]}'`);
}
