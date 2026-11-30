import { positionals } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
import { PRESETS } from "../../presets";
import { configActions, configArgs } from "./shared";

const presetUpgrade = defineCommand({
  name: "upgrade",
  description: "Replace unmodified broad comment/test presets with independent checks",
  args: configArgs,
  run: async (ctx) => {
    configActions(ctx.args).upgradePresets();
  },
});

const presetAdd = defineCommand({
  name: "add",
  description: "Add presets without overwriting customised questions",
  args: configArgs,
  positionals: positionals({ names: { variadic: true, description: `${Object.keys(PRESETS).join(", ")} or all` } }),
  prompts: true,
  examples: ["argus config preset add comments tests"],
  run: async (ctx) => {
    await configActions(ctx.args).addPresets(ctx.positionals.names);
  },
});

export const preset = defineCommand({
  name: "preset",
  description: "Add built-in review presets",
  subcommands: [presetAdd, presetUpgrade],
});
