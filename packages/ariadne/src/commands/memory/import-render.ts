import { describeFlag } from "../../domain/privacy";
import { fenced } from "../../domain/quote";
import { escapeHidden } from "../../domain/visible-text";
import type { ImportApplied, ImportPreview } from "../../services/memory-import/apply";
import type { CandidateFile, ImportCandidates } from "../../services/memory-import/candidates";
import type { ImportUndone, ImportUndoPreview } from "../../services/memory-import/undo";

const SHORT_HASH = 12;
const BLOCK_SEPARATOR = "\n\n";

export function renderCandidates(candidates: ImportCandidates): string {
  return escapeHidden(candidatesText(candidates));
}

function candidatesText(candidates: ImportCandidates): string {
  const { directory } = candidates;
  const notes = candidates.notes.map((note) => `note: ${note}`);
  if (directory === null) {
    return [`ari found no Claude Code memory directory; it looked in ${candidates.looked.join(", ")}`, ...notes].join(
      "\n",
    );
  }
  const shared = candidates.shared ? ", shared with other projects" : "";
  const head = [
    `Claude Code's auto memory: ${directory} (via ${candidates.via ?? "none"}${shared}; auto memory ${candidates.autoMemory})`,
    ...notes,
    candidates.notice,
  ].join("\n");
  const pending = candidates.files.filter((file) => file.body !== null).map(fileBlock);
  const decided = candidates.files.length - pending.length;
  const summary = `${candidates.pending} of ${candidates.files.length} file(s) pending, ${decided} decided or skipped.`;
  return [head, ...pending, `${summary} ${candidates.next}`].join(BLOCK_SEPARATOR);
}

function fileBlock(file: CandidateFile): string {
  const hash = file.sha256 === null ? "" : `, ${file.sha256.slice(0, SHORT_HASH)}`;
  const tier = file.suggested.local ? "local" : "committed";
  const flags =
    file.privacy.length === 0
      ? "no privacy flags"
      : `privacy: ${file.privacy.map(({ flag, line }) => `${describeFlag(flag)} on line ${line}`).join(", ")}`;
  const index = file.index ? `; index linking ${file.links.length === 0 ? "no file" : file.links.join(", ")}` : "";
  const where = file.worktree === null ? "" : `; imported in ${file.worktree}, which no longer exists`;
  return [
    `${file.name} (${file.status}${hash}): suggested ${file.suggested.kind}, ${tier}; ${flags}${index}${where}`,
    fenced(file.body ?? ""),
  ].join("\n");
}

export function renderImportApplied(result: ImportApplied | ImportPreview): string {
  const committed = result.created.filter((item) => item.tier === "committed").length;
  const local = result.created.length - committed;
  const entries = `${result.created.length} ${result.created.length === 1 ? "entry" : "entries"}`;
  const tally = `(${committed} committed, ${local} local) and recorded ${result.imported.length} file(s) as imported and ${result.rejected.length} as rejected`;
  if ("dryRun" in result) {
    const ids = result.created.map((item) => `  ${item.id} (${item.kind}, ${item.tier})`);
    return [`Would import ${entries} from Claude Code's auto memory ${tally}; nothing was written.`, ...ids].join("\n");
  }
  const lines = [
    `Imported ${entries} from Claude Code's auto memory ${tally}. Undo with 'ari memory --import --undo ${result.ledger}'.`,
  ];
  if (committed > 0) {
    lines.push(
      `Commit the ${committed} new file(s) under .ari/knowledge/ on this branch; until a branch that holds them is merged, other branches see these files as imported elsewhere.`,
    );
  }
  return lines.join("\n");
}

export function renderImportUndone(result: ImportUndone | ImportUndoPreview): string {
  const removed = `${result.removed.length} ${result.removed.length === 1 ? "entry" : "entries"}`;
  const reopened = `${result.reopened.length} file(s)`;
  if ("dryRun" in result) {
    return `Would undo import ${result.undoes}: remove ${removed}; ${reopened} would be pending again. Nothing was changed.`;
  }
  return `Undid import ${result.undoes}: removed ${removed}; ${reopened} are pending again.`;
}
