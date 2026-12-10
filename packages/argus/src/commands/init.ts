import { mkdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { args, Exit, FAILURE_EXIT_CODE, hasErrorCode, UsageError } from "@r5n/cli-core";
import { ARGUS_DIR, JSON_INDENT } from "../constants";
import { defineCommand } from "../define-command";
import { defaultConfig } from "../presets";
import { shellCommand } from "../reports/shell";
import { validateStringOptions } from "./options";

const PRESETS = ["naming", "all"] as const;
type InitPreset = (typeof PRESETS)[number];

function initPreset(value: string): InitPreset {
  const preset = PRESETS.find((entry) => entry === value);
  if (!preset) throw new UsageError("Preset must be naming or all", "Use --preset naming or --preset all");
  return preset;
}

function requireDirectory(root: string): void {
  let directory: boolean;
  try {
    directory = statSync(root).isDirectory();
  } catch (cause) {
    throw new Exit(`Project root must be an existing directory: ${root}`, undefined, FAILURE_EXIT_CODE, { cause });
  }
  if (!directory) throw new Exit(`Project root must be an existing directory: ${root}`);
}

function writeConfig(path: string, source: string): void {
  const directory = dirname(path);
  try {
    mkdirSync(directory, { recursive: true });
  } catch (cause) {
    throw new Exit(
      `Cannot create the config directory: ${directory}`,
      "Choose a config path whose parent directories can be created",
      FAILURE_EXIT_CODE,
      { cause },
    );
  }
  try {
    writeFileSync(path, source, { flag: "wx" });
  } catch (cause) {
    const hint = hasErrorCode(cause, "EEXIST")
      ? "Choose a new config path; existing files are never overwritten"
      : "Check the path and the permissions of its directory";
    throw new Exit(`Cannot create ${path}`, hint, FAILURE_EXIT_CODE, { cause });
  }
}

export const init = defineCommand({
  name: "init",
  description: "Create an Argus project config",
  tier: "advanced",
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
    requireDirectory(root);
    const config = defaultConfig(relative(dirname(path), root) || ".", preset);
    writeConfig(path, `${JSON.stringify(config, null, JSON_INDENT)}\n`);
    const next = shellCommand([
      "argus",
      "run",
      "--dry-run",
      "--config",
      path,
      ...(config.questions.changes.length ? ["--base", "HEAD"] : []),
    ]);
    ctx.output.result({ config: path, root, preset, next }, () => `Created ${path}\nPreview the requests:\n${next}`);
  },
});
