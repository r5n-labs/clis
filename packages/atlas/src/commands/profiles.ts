import { args, Exit, positionals } from "@r5n/cli-core";
import { defineCommand } from "../define-command";
import { loadAtlasConfig } from "../services/config";
import { listProfiles, renderProfile, renderProfileList, showProfile } from "../services/profile-report";
import { resolveWorkingDirectory } from "../utils";

const CWD_USAGE = "Usage: atlas profiles <list|show> --cwd <dir>";

export const profilesList = defineCommand({
  args: args({ cwd: { description: "Working directory override", type: "string" } }),
  description: "List available profiles and the configs they come from",
  examples: ["atlas profiles list", "atlas profiles list --cwd apps/web --json"],
  json: true,
  name: "list",
  run: async (ctx) => {
    const loaded = loadAtlasConfig({ cwd: resolveWorkingDirectory(ctx.args.cwd, CWD_USAGE) });
    ctx.output.result(listProfiles(loaded), renderProfileList);
  },
});

export const profilesShow = defineCommand({
  args: args({ cwd: { description: "Working directory override", type: "string" } }),
  description: "Show one Atlas profile and its source",
  examples: ["atlas profiles show app:web", "atlas profiles show app:web --json"],
  json: true,
  name: "show",
  positionals: positionals({ profile: { description: "Profile name", required: true } }),
  run: async (ctx) => {
    const loaded = loadAtlasConfig({ cwd: resolveWorkingDirectory(ctx.args.cwd, CWD_USAGE) });
    const report = showProfile(loaded, ctx.positionals.profile);
    if (!report) {
      throw new Exit(`Unknown Atlas profile: ${ctx.positionals.profile}`, "Run 'atlas profiles list'");
    }
    ctx.output.result(report, renderProfile);
  },
});

export const profiles = defineCommand({
  description: "Inspect Atlas profiles",
  name: "profiles",
  subcommands: [profilesList, profilesShow],
});
