import { color, log, positionals } from "@r5n/cli-core";
import { defineCommand } from "../../../define-command";
import { warnProfilesDeprecated } from "../../../legacy/deprecation";
import { resolveProfile } from "../../../utils";

export const profileDefault = defineCommand({
  name: "default",
  description: "Set the default profile",
  positionals: positionals({ name: { description: "Profile name to set as default", required: true } }),
  json: true,
  examples: ["hydra legacy profile default org"],
  run: async (ctx) => {
    warnProfilesDeprecated();
    const { name } = resolveProfile(ctx.config, ctx.positionals.name);
    const changed = ctx.config.get("defaultProfile") !== name;
    if (changed) ctx.config.set("defaultProfile", name);
    log.info(
      changed ? `${color.green("Default profile set to")} "${name}".` : `"${name}" is already the default profile.`,
    );
    ctx.output.result({ changed, defaultProfile: name });
  },
});
