import { args, color, Exit, log, positionals, validateKnownArgs } from "@r5n/cli-core";
import { BaseCommand, type Ctx } from "../../base-command";
import { defaultTartStore } from "../../drivers/tart/driver";
import { homeOf } from "../../home";
import { GoldenError, promoteGolden } from "../../images";

const promoteArgs = args({
  approve: {
    description: "The SHA-256 of the golden's disk, which a golden for secret-bearing pools needs",
    type: "string",
  },
});

const promotePositionals = positionals({ golden: { description: "The candidate golden to promote" } });

type PromoteCtx = Ctx<typeof promoteArgs, typeof promotePositionals>;

export class ImagePromoteCommand extends BaseCommand {
  name = "promote";
  description = "Promote a candidate Tart golden, so new guests of its pools start from it";
  args = promoteArgs;
  positionals = promotePositionals;

  async execute(ctx: PromoteCtx) {
    validateKnownArgs(ctx.args, promoteArgs, "Run 'hydra image promote --help' for supported options");
    const name = ctx.positionals.golden;
    if (!name) throw new Exit("Name the golden to promote", "hydra image list shows the candidates");
    log.info(`Checking the disk and configuration of ${name} against its recorded hashes`);
    const promoted = await promoteGolden({
      approve: ctx.args.approve,
      home: homeOf(ctx.config),
      name,
      store: defaultTartStore(),
    }).catch((error: unknown) => {
      if (!(error instanceof GoldenError)) throw error;
      const hint =
        error.reason === "approval"
          ? "Review the candidate, then pass --approve with the disk SHA-256 that hydra image list shows"
          : "hydra image list shows the recorded goldens";
      throw new Exit(error.message, hint);
    });
    log.success(
      `${color.bold(promoted.name)} is the promoted ${promoted.variant === "secret" ? "secret-bearing " : ""}${promoted.guestOs} golden`,
    );
  }
}
