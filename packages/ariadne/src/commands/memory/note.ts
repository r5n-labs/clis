import { args, positionals } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
import { KNOWLEDGE_KINDS } from "../../domain/knowledge";
import { type NoteDocument, noteDocument } from "../../services/documents";
import { splitGlobList } from "../../services/knowledge";
import { projectRoot } from "../shared";

const WORD_SEPARATOR = " ";

export const note = defineCommand({
  name: "note",
  tier: "advanced",
  description:
    "Add a note to the active task, a project knowledge entry with --global, or a local one that stays in this clone with --local",
  args: args({
    global: { default: false, description: "Write a project knowledge entry instead of a task note", type: "boolean" },
    kind: {
      description: `Entry kind with --global or --local: ${KNOWLEDGE_KINDS.join(", ")} (default: fact)`,
      type: "string",
    },
    local: {
      default: false,
      description: "Write a local knowledge entry that stays in this clone and is never committed",
      type: "boolean",
    },
    scope: {
      description: "Comma-separated globs the entry applies to, with --global or --local (default: everywhere)",
      type: "string",
    },
  }),
  positionals: positionals({ text: { description: "The note text", required: true, variadic: true } }),
  json: true,
  examples: [
    'ari note "The fixture needs a real git repository"',
    'ari note --global --kind constraint --scope "packages/atlas/src/**" "Profile resolution stays synchronous"',
    'ari note --local "The staging database answers on a private host"',
  ],
  run: async (ctx) => {
    const { global, kind, local, scope } = ctx.args;
    const input = {
      global,
      kind,
      local,
      scope: scope === undefined ? undefined : splitGlobList(scope),
      text: ctx.positionals.text.join(WORD_SEPARATOR),
    };
    ctx.output.result(await noteDocument(await projectRoot(), input), renderNote);
  },
});

function renderNote(result: NoteDocument): string {
  switch (result.target) {
    case "task":
      return `Added note ${result.index} to ${result.task}`;
    case "knowledge":
      return `Added ${result.entry.kind} ${result.entry.id} to .ari/knowledge`;
    case "local":
      return `Added ${result.entry.kind} ${result.entry.id} to local knowledge (this clone only, never committed)`;
  }
}
