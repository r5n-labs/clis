import { join } from "node:path";
import { args, color, log } from "@r5n/cli-core";
import { ATLAS_CONFIG_FILE, ATLAS_DIR, DEFAULT_ATLAS_CONFIG } from "../constants";
import { defineCommand } from "../define-command";
import { nearestProjectConfig } from "../services/config-discovery";
import { writePrivateFile } from "../services/file-output";
import { canonicalPath, homeDirectory } from "../utils";

const JSON_INDENT = 2;

export const init = defineCommand({
  args: args({ global: { alias: "g", default: false, description: "Write ~/.atlas/config.json", type: "boolean" } }),
  description: "Create an Atlas config",
  examples: ["atlas init", "atlas init --global --json"],
  json: true,
  name: "init",
  run: async (ctx) => {
    const home = homeDirectory();
    const root = ctx.args.global ? home : process.cwd();
    const configPath = join(root, ATLAS_DIR, ATLAS_CONFIG_FILE);
    const rerun = ctx.args.global ? "atlas init --global" : "atlas init";
    const hidden = canonicalPath(root) === canonicalPath(home) ? undefined : nearestProjectConfig(root, home);

    await writePrivateFile(configPath, `${JSON.stringify(DEFAULT_ATLAS_CONFIG, null, JSON_INDENT)}\n`, {
      existsHint: `Delete ${configPath} and run '${rerun}' again to start from an empty config`,
      force: false,
      label: "Atlas config",
    });
    log.success(`Created ${color.green(configPath)}`);
    if (hidden !== undefined) {
      log.warn(color.yellow(`Profiles in ${hidden} are now hidden from ${root} down`), { output: process.stderr });
    }
    ctx.output.result({ path: configPath });
  },
});
