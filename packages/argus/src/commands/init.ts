import { mkdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { args, Exit, UsageError } from "@r5n/cli-core";
import { ARGUS_DIR, JSON_INDENT } from "../constants";
import { defineCommand } from "../define-command";
import { defaultConfig } from "../presets";
import { shellArgument } from "../reports/llm-summary";
import { validateStringOptions } from "./options";

const PRESETS = ["naming", "all"] as const;
type InitPreset = (typeof PRESETS)[number];

function initPreset(value: string): InitPreset {
  const preset = PRESETS.find((entry) => entry === value);
  if (!preset) throw new UsageError("Preset must be naming or all", "Use --preset naming or --preset all");
  return preset;
}

export const init = defineCommand({
  name: "init",
  description: "Create an Argus project config",
  args: args({
    config: { type: "string", description: "Where to create config.json" },
    root: { type: "string", description: "Project to review (defaults to current directory)" },
    preset: { type: "string", default: "naming", description: "naming or all" },
  }),
  json: true,
  examples: ["argus init", "argus init --root ../game --config ../game-review/config.json --preset all"],
  run: async (ctx) => {
    validateStringOptions(ctx.args, ["config", "root"]);
    const preset = initPreset(ctx.args.preset);
    const path = resolve(ctx.args.config ?? join(ARGUS_DIR, "config.json"));
    const root = resolve(ctx.args.root ?? process.cwd());
    try {
      if (!statSync(root).isDirectory()) throw new Error("Not a directory");
    } catch {
      throw new Exit(`Project root must be an existing directory: ${root}`);
    }
    const config = defaultConfig(relative(dirname(path), root) || ".", preset);
    mkdirSync(dirname(path), { recursive: true });
    try {
      writeFileSync(path, `${JSON.stringify(config, null, JSON_INDENT)}\n`, { flag: "wx" });
    } catch {
      throw new Exit(`Cannot create ${path}`, "Choose a new config path; existing files are never overwritten");
    }
    const next = [
      "argus",
      "check",
      "--config",
      shellArgument(path),
      ...(config.questions.changes.length ? ["--base", "HEAD"] : []),
    ].join(" ");
    ctx.output.result({ config: path, root, preset, next }, () => `Created ${path}\nPreview requests:\n${next}`);
  },
});
