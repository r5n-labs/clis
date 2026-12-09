import { existsSync } from "node:fs";
import { Exit } from "@r5n/cli-core";
import type { KnowledgeEntry } from "../../domain/types";
import { locateClaudeMemory } from "../claude-memory/locate";
import { memoryFileNames } from "../claude-memory/scan";
import { activeTextBytes, localIds, localKnowledgeDirectory, localPath, readLocalEntry } from "../local-knowledge";
import { importContext } from "../memory-import/candidates";
import { readImportState } from "../memory-import/status";
import { autoMemoryDecisionAt } from "./auto-memory";
import { type DoctorCheck, fail, pass, warn } from "./result";

const IMPORT = "Claude Code memory import";
const LOCAL = "local knowledge";
const IMPORT_COMMAND = "ari memory --import";
const ARCHIVE_HINT = "Archive local entries with 'ari memory <id> --archive'";

export async function checkMemoryImport(root: string, environment: NodeJS.ProcessEnv): Promise<DoctorCheck[]> {
  const context = await importContext(root, environment);
  const location = locateClaudeMemory(context);
  const { directory } = location;
  if (directory === null || memoryFileNames(directory).length === 0) return [];
  const off = autoMemoryDecisionAt(root, context.mainCheckout, environment).off;
  if (!off) return [pass(IMPORT, "Claude Code's auto memory is on here, so ari does not offer the import")];
  if (location.via !== "project" || location.shared) {
    return [
      pass(
        IMPORT,
        `${directory} serves other projects too (${location.via ?? "unknown"}), so ari does not offer the import; '${IMPORT_COMMAND}' still reads it`,
      ),
    ];
  }
  const state = readImportState(context, location);
  const total = state.files.length;
  if (state.pending === 0) return [pass(IMPORT, `${total} file(s) in ${directory} are imported or rejected`)];
  const gone = state.files.filter((file) => file.pending && file.status === "elsewhere");
  const worktrees = [...new Set(gone.flatMap((file) => (file.worktree === null ? [] : [file.worktree])))];
  const elsewhere =
    gone.length === 0
      ? ""
      : `; ${gone.length} of them were imported in ${worktrees.join(", ")}, which no longer exists, and are not on this branch`;
  return [
    warn(
      IMPORT,
      `${state.pending} of ${total} file(s) in ${directory} are neither imported nor rejected${elsewhere}`,
      IMPORT_COMMAND,
    ),
  ];
}

export function checkLocalKnowledge(local: string, maxBytes: number): DoctorCheck[] {
  if (!existsSync(localKnowledgeDirectory(local))) return [];
  const entries: KnowledgeEntry[] = [];
  for (const id of localIds(local)) {
    try {
      const entry = readLocalEntry(local, id);
      if (entry !== null) entries.push(entry);
    } catch (error) {
      if (!(error instanceof Exit)) throw error;
      const path = localPath(local, id);
      return [
        fail(LOCAL, `${path} cannot be read: ${error.message}`, `Fix or delete ${path}; local entries are not in git`),
      ];
    }
  }
  const count = entries.length;
  const bytes = activeTextBytes(entries);
  const used = `${count} local ${count === 1 ? "entry" : "entries"}, ${bytes} of ${maxBytes} bytes of active local knowledge`;
  return [bytes <= maxBytes ? pass(LOCAL, used) : warn(LOCAL, `${used}: over the budget`, ARCHIVE_HINT)];
}
