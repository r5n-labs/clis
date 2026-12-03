import { args, color, Exit, log, positionals } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
import { defaultTartStore } from "../../drivers/tart/driver";
import { exitOnAsync } from "../../exit-on";
import { homeOf } from "../../home";
import { GoldenError, promoteGolden } from "../../images";

const promoteArgs = args({
  approve: {
    description: "The SHA-256 of the golden's disk, which a golden for secret-bearing pools needs",
    type: "string",
  },
});

const promotePositionals = positionals({ golden: { description: "The candidate golden to promote" } });

export const imagePromote = defineCommand({
  name: "promote",
  description: "Promote a candidate Tart golden, so new guests of its pools start from it",
  args: promoteArgs,
  positionals: promotePositionals,
  run: async (ctx) => {
    const name = ctx.positionals.golden;
    if (!name) throw new Exit("Name the golden to promote", "hydra image list shows the candidates");
    log.info(`Checking the disk and configuration of ${name} against its recorded hashes`);
    const promoted = await exitOnAsync(
      GoldenError,
      (error) =>
        error.reason === "approval"
          ? "Review the candidate, then pass --approve with the disk SHA-256 that hydra image list shows"
          : "hydra image list shows the recorded goldens",
      () => promoteGolden({ approve: ctx.args.approve, home: homeOf(ctx.config), name, store: defaultTartStore() }),
    );
    log.success(
      `${color.bold(promoted.name)} is the promoted ${promoted.variant === "secret" ? "secret-bearing " : ""}${promoted.guestOs} golden`,
    );
  },
});
