import { args, positionals } from "@r5n/cli-core";
import { defineCommand } from "../define-command";
import { loadAtlasConfig, unknownProfileError } from "../services/config";
import { listProfiles, renderProfile, renderProfileList, showProfile } from "../services/profile-report";
import { resolveWorkingDirectory } from "../utils";

const CWD_USAGE = "Usage: atlas profiles [profile] --cwd <dir>";

export const profiles = defineCommand({
  args: args({ cwd: { description: "Working directory override", type: "string" } }),
  description: "List Atlas profiles, or show one profile and its source",
  examples: ["atlas profiles", "atlas profiles app:web --json", "atlas profiles --cwd apps/web"],
  json: true,
  name: "profiles",
  positionals: positionals({ profile: { description: "Profile to show; omit it to list every profile" } }),
  run: async (ctx) => {
    const loaded = loadAtlasConfig({ cwd: resolveWorkingDirectory(ctx.args.cwd, CWD_USAGE) });
    const name = ctx.positionals.profile;
    if (name === undefined) {
      ctx.output.result(listProfiles(loaded), renderProfileList);
      return;
    }

    const report = showProfile(loaded, name);
    if (!report) throw unknownProfileError(name);
    ctx.output.result(report, renderProfile);
  },
});
