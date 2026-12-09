import { args, canPrompt, positionals, UsageError } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
import { configActions, configArgs } from "./shared";

export const question = defineCommand({
  name: "question",
  description: "Add a review question, or edit or remove one by ID",
  args: args({
    ...configArgs,
    file: {
      type: "string",
      description:
        "JSON question to add, or a JSON patch of an existing question (minConcernProbability: null disables it)",
    },
    remove: { type: "boolean", default: false, description: "Remove the question; its cached answers are kept" },
  }),
  positionals: positionals({
    group: { required: true, description: "Target group, for example methods" },
    id: { description: "Configured question ID (omit to add a question)" },
  }),
  examples: [
    "argus config question methods --file question.json",
    "argus config question methods naming-accuracy --file patch.json",
    "argus config question methods naming-accuracy --remove",
  ],
  run: async (ctx) => {
    const { group, id } = ctx.positionals;
    const { file, remove } = ctx.args;
    if (remove && id === undefined)
      throw new UsageError("--remove needs a question ID", "Use argus config question <group> <id> --remove");
    if (remove && file !== undefined) throw new UsageError("Choose either --remove or --file");
    const actions = configActions(ctx.args, canPrompt(ctx));
    if (id === undefined) return actions.addQuestion(group, file);
    if (remove) return actions.removeQuestion(group, id);
    return actions.editQuestion(group, id, file);
  },
});
