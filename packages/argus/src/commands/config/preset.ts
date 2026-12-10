import { canPrompt, positionals } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
import { PRESETS } from "../../presets";
import { configActions, configArgs } from "./shared";

export const preset = defineCommand({
  name: "preset",
  description: "Add built-in review presets without overwriting customised questions",
  args: configArgs,
  positionals: positionals({
    names: { variadic: true, description: `${Object.keys(PRESETS).join(", ")} or all (omit to choose in a terminal)` },
  }),
  prompts: true,
  examples: [
    "argus config preset naming architecture",
    "argus config preset comment-contradictions contract-explanations test-meaningfulness test-promises",
  ],
  run: async (ctx) => {
    await configActions(ctx.args, canPrompt(ctx)).addPresets(ctx.positionals.names);
  },
});
