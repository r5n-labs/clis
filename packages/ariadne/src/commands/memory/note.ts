import { args, positionals, UsageError } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
import { KNOWLEDGE_KINDS } from "../../domain/knowledge";
import type { KnowledgeEntry, KnowledgeKind } from "../../domain/types";
import { addGlobalNote, isKnowledgeKind, splitGlobList } from "../../services/knowledge";
import { repositoryRoot } from "../../services/repo";
import { addNote } from "../../services/workflow";

type NoteResult =
  | { target: "task"; task: string; index: number; at: string; text: string }
  | { target: "knowledge"; entry: KnowledgeEntry };

const DEFAULT_KIND: KnowledgeKind = "fact";
const WORD_SEPARATOR = " ";

export const note = defineCommand({
  name: "note",
  description: "Add a note to the active task, or a project knowledge entry with --global",
  args: args({
    global: { default: false, description: "Write a project knowledge entry instead of a task note", type: "boolean" },
    kind: { description: `Entry kind with --global: ${KNOWLEDGE_KINDS.join(", ")} (default: fact)`, type: "string" },
    scope: {
      description: "Comma-separated globs the entry applies to, with --global (default: everywhere)",
      type: "string",
    },
  }),
  positionals: positionals({ text: { description: "The note text", required: true, variadic: true } }),
  json: true,
  examples: [
    'ari note "The fixture needs a real git repository"',
    'ari note --global --kind constraint --scope "packages/atlas/src/**" "Profile resolution stays synchronous"',
  ],
  run: async (ctx) => {
    const text = ctx.positionals.text.join(WORD_SEPARATOR);
    const { global, kind, scope } = ctx.args;
    if (!global && (kind !== undefined || scope !== undefined)) {
      throw new UsageError("--kind and --scope apply only to knowledge entries", "Add --global, or drop them");
    }
    const entryKind = kind ?? DEFAULT_KIND;
    if (!isKnowledgeKind(entryKind)) {
      throw new UsageError(
        `--kind must be one of ${KNOWLEDGE_KINDS.join(", ")}, got "${entryKind}"`,
        "Pass --kind fact",
      );
    }
    const root = await repositoryRoot(process.cwd());
    if (global) {
      const draft = { kind: entryKind, scope: splitGlobList(scope ?? ""), text };
      const entry = await addGlobalNote(root, draft);
      ctx.output.result<NoteResult>({ entry, target: "knowledge" }, renderNote);
      return;
    }
    const task = await addNote(root, text);
    const index = task.record.notes.length - 1;
    const added = task.record.notes[index];
    const at = added?.at ?? "";
    const result: NoteResult = { at, index, target: "task", task: task.contract.id, text: added?.text ?? text };
    ctx.output.result(result, renderNote);
  },
});

function renderNote(result: NoteResult): string {
  return result.target === "task"
    ? `Added note ${result.index} to ${result.task}`
    : `Added ${result.entry.kind} ${result.entry.id} to .ari/knowledge`;
}
