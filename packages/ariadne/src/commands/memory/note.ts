import { args, positionals, UsageError } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
import { KNOWLEDGE_KINDS } from "../../domain/knowledge";
import { type NoteDocument, noteDocument } from "../../services/documents";
import { splitGlobList } from "../../services/knowledge";
import { readNoteFile, readNoteStdin } from "../../services/note-input";
import { optionalText, projectRoot, requireOutsideRun, SUPERSEDE_IN_RUN_HINT, warned } from "../shared";

const WORD_SEPARATOR = " ";
const SOURCES_HINT = "Pass the text as arguments, with --file <path> or with --stdin";
const SUPERSEDE_COMMAND = "ari note --supersedes";

export const note = defineCommand({
  name: "note",
  tier: "advanced",
  description:
    "Add a note to the active task, a project knowledge entry with --global, or a local one that stays in this clone with --local",
  args: args({
    file: {
      description: "Read the note text from this regular file (UTF-8, at most 64 KiB) instead of the arguments",
      type: "string",
    },
    force: {
      default: false,
      description: "With --supersedes: allow superseding a constraint or decision",
      type: "boolean",
    },
    global: { default: false, description: "Write a project knowledge entry instead of a task note", type: "boolean" },
    kind: {
      description: `Entry kind with --global or --local: ${KNOWLEDGE_KINDS.join(", ")} (default: fact; with --supersedes, the old entry's kind)`,
      type: "string",
    },
    local: {
      default: false,
      description: "Write a local knowledge entry that stays in this clone and is never committed",
      type: "boolean",
    },
    scope: {
      description:
        "Comma-separated globs the entry applies to, with --global or --local (default: everywhere; with --supersedes, the old entry's scope)",
      type: "string",
    },
    stdin: {
      default: false,
      description: "Read the note text from standard input (UTF-8, at most 64 KiB) instead of the arguments",
      type: "boolean",
    },
    supersedes: {
      description:
        "With --global: archive this committed entry in the same command, superseded by the new one, which keeps its kind and scope unless --kind or --scope is given",
      type: "string",
    },
  }),
  positionals: positionals({
    text: { description: "The note text, unless --file or --stdin gives it", variadic: true },
  }),
  json: true,
  examples: [
    'ari note "The fixture needs a real git repository"',
    'ari note --global --kind constraint --scope "packages/atlas/src/**" "Profile resolution stays synchronous"',
    'ari note --global --supersedes builds-use-npm "Builds use Bun, not npm"',
    'ari note --local "The staging database answers on a private host"',
    "ari note --global --kind gotcha --file notes/finding.md",
  ],
  run: async (ctx) => {
    const { file, force, global, kind, local, scope, stdin } = ctx.args;
    if (ctx.args.supersedes !== undefined) requireOutsideRun(SUPERSEDE_COMMAND, SUPERSEDE_IN_RUN_HINT);
    const input = {
      force,
      global,
      kind,
      local,
      readText: noteSource(ctx.positionals.text, file, stdin),
      scope: scope === undefined ? undefined : splitGlobList(scope),
      supersedes: optionalText(ctx.args.supersedes, "--supersedes"),
    };
    const result = await noteDocument(await projectRoot(), input);
    ctx.output.result(result.target === "knowledge" ? warned(result) : result, renderNote);
  },
});

function noteSource(words: readonly string[], file: string | undefined, stdin: boolean): () => Promise<string> {
  if (file !== undefined && stdin) throw new UsageError("--file and --stdin exclude each other", "Pass one of them");
  if ((file !== undefined || stdin) && words.length > 0) {
    throw new UsageError("--file and --stdin take the place of the note text", `${SOURCES_HINT}, only one of them`);
  }
  if (file !== undefined) return async () => readNoteFile(file);
  if (stdin) return readNoteStdin;
  if (words.length === 0) throw new UsageError("ari note needs text", SOURCES_HINT);
  const text = words.join(WORD_SEPARATOR);
  return async () => text;
}

function renderNote(result: NoteDocument): string {
  switch (result.target) {
    case "task":
      return `Added note ${result.index} to ${result.task}`;
    case "knowledge":
      return `Added ${result.entry.kind} ${result.entry.id} to .ari/knowledge${supersededLine(result)}`;
    case "local":
      return `Added ${result.entry.kind} ${result.entry.id} to local knowledge (this clone only, never committed)`;
  }
}

function supersededLine(result: Extract<NoteDocument, { target: "knowledge" }>): string {
  const [link] = result.superseded ?? [];
  if (link === undefined || result.ledger === undefined) return "";
  return `; it supersedes ${link.id}, now archived. Undo both with 'ari memory --sleep --undo ${result.ledger}'`;
}
