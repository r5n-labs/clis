import { args, positionals } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
import { configActions, configArgs } from "./shared";

const questionArgs = args({
  ...configArgs,
  file: {
    type: "string",
    description: "JSON question file; edit patches fields (minConcernProbability: null disables it)",
  },
});
const groupPositional = { group: { description: "Target group, for example methods" } };
const questionPositionals = positionals({ ...groupPositional, id: { description: "Configured question ID" } });

const questionAdd = defineCommand({
  name: "add",
  description: "Add a question with guided prompts or --file",
  args: questionArgs,
  positionals: positionals(groupPositional),
  prompts: true,
  examples: ["argus config question add methods --file question.json"],
  run: async (ctx) => {
    await configActions(ctx.args).addQuestion(ctx.positionals.group, ctx.args.file);
  },
});

const questionEdit = defineCommand({
  name: "edit",
  description: "Edit a question with guided prompts or --file",
  args: questionArgs,
  positionals: questionPositionals,
  prompts: true,
  examples: ["argus config question edit methods naming-accuracy --file patch.json"],
  run: async (ctx) => {
    await configActions(ctx.args).editQuestion(ctx.positionals.group, ctx.positionals.id, ctx.args.file);
  },
});

const questionRemove = defineCommand({
  name: "remove",
  description: "Remove a question while retaining its cached answers",
  args: configArgs,
  positionals: questionPositionals,
  prompts: true,
  examples: ["argus config question remove methods naming-accuracy"],
  run: async (ctx) => {
    await configActions(ctx.args).removeQuestion(ctx.positionals.group, ctx.positionals.id);
  },
});

export const question = defineCommand({
  name: "question",
  description: "Add, edit or remove review questions",
  subcommands: [questionAdd, questionEdit, questionRemove],
});
