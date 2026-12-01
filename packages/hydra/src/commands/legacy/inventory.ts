import { color, log } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
import { groupArg } from "../../legacy/consent";
import { isDrained, readDrainGroups } from "../../legacy/drain-group";
import { inventoryLine } from "../../legacy/format";
import { isOwn, type LegacyRunner, openFleet } from "../../legacy/inventory";

export const legacyInventory = defineCommand({
  name: "inventory",
  description: "List a 0.x fleet's runners, here and on GitHub",
  args: groupArg,
  json: true,
  examples: ["hydra legacy inventory", "hydra legacy inventory --json"],
  run: async (ctx) => {
    const { github, inventory } = await openFleet(ctx.config);
    const groups = await readDrainGroups(github, inventory.scopes, ctx.args.group);
    const profiles = ctx.config.get("profiles");
    const sections = new Map<string, LegacyRunner[]>();
    for (const runner of inventory.runners) {
      const key = runner.entry ? runner.entry.profile : "";
      sections.set(key, [...(sections.get(key) ?? []), runner]);
    }

    const lines: string[] = [];
    for (const [profile, runners] of sections) {
      if (lines.length > 0) lines.push("");
      const url = Object.hasOwn(profiles, profile) ? profiles[profile]?.url : undefined;
      lines.push(
        profile ? `${color.bold(profile)} ${color.dim(url ?? "no such profile")}` : color.bold("Not recorded"),
      );
      const sorted = runners.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      for (const runner of sorted) lines.push(inventoryLine(runner, isDrained(groups, runner)));
    }
    if (lines.length === 0) lines.push(color.dim("No runners in this home."));

    const runners = inventory.runners;
    const count = (test: (runner: LegacyRunner) => boolean) => runners.filter(test).length;
    lines.push(
      "",
      color.dim(
        [
          `${runners.length} runner(s)`,
          `${count(isOwn)} provably this home's`,
          `${count((runner) => runner.process.kind === "running" || runner.process.kind === "unproven")} running`,
          `${count((runner) => runner.github?.busy === true)} busy`,
          `${count((runner) => isDrained(groups, runner))} drained into ${ctx.args.group}`,
          `${count((runner) => runner.layout.kind === "self-updated")} self-updated`,
          `${count((runner) => runner.refusal !== undefined)} left alone`,
        ].join(", "),
      ),
    );
    log.info(lines.join("\n"));
    ctx.output.result({
      runners: runners.map((runner) => ({
        directory: runner.directory,
        drained: isDrained(groups, runner),
        github: runner.github,
        layout: runner.layout.kind,
        name: runner.name,
        own: isOwn(runner),
        process: runner.process,
        profile: runner.entry?.profile,
        refusal: runner.refusal,
      })),
    });
  },
});
