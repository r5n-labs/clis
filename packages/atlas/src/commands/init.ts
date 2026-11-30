import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { args, color, log } from "@r5n/cli-core";
import { ATLAS_CONFIG_FILE, ATLAS_DIR, DEFAULT_ATLAS_CONFIG } from "../constants";
import { defineCommand } from "../define-command";
import { writePrivateFile } from "../services/file-output";
import { homeDirectory } from "../utils";

const JSON_INDENT = 2;

export const init = defineCommand({
  args: args({
    force: { alias: "f", default: false, description: "Overwrite an existing config", type: "boolean" },
    global: { alias: "g", default: false, description: "Write ~/.atlas/config.json", type: "boolean" },
  }),
  description: "Create an Atlas config",
  examples: ["atlas init", "atlas init --global --json"],
  json: true,
  name: "init",
  run: async (ctx) => {
    const root = ctx.args.global ? homeDirectory() : process.cwd();
    const configPath = join(root, ATLAS_DIR, ATLAS_CONFIG_FILE);

    await mkdir(join(root, ATLAS_DIR), { recursive: true });
    await writePrivateFile(
      configPath,
      `${JSON.stringify(DEFAULT_ATLAS_CONFIG, null, JSON_INDENT)}\n`,
      ctx.args.force,
      "Atlas config",
    );
    log.success(`Created ${color.green(configPath)}`);
    ctx.output.result({ path: configPath });
  },
});
