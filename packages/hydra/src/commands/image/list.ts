import { color, log, validateKnownArgs } from "@r5n/cli-core";
import { BaseCommand, type Ctx } from "../../base-command";
import { homeOf } from "../../home";
import { readGoldens } from "../../images";

export class ImageListCommand extends BaseCommand {
  name = "list";
  description = "List the Tart goldens this home recorded, with their state and disk hash";

  async execute(ctx: Ctx) {
    validateKnownArgs(ctx.args, this.args, "Run 'hydra image list --help' for supported options");
    const goldens = readGoldens(homeOf(ctx.config));
    if (goldens.length === 0) {
      log.info("No Tart goldens are recorded; build one with hydra image build macos --base <image@sha256:digest>");
      return;
    }
    const lines = goldens.map((golden) =>
      [
        `${color.bold(golden.name)}  ${golden.status}`,
        color.dim(
          `  ${golden.guestOs} · ${golden.variant === "secret" ? "secret-bearing" : "general"} · built ${golden.builtAt}`,
        ),
        color.dim(`  base ${golden.base}`),
        color.dim(`  disk sha256 ${golden.sha256.disk}`),
      ].join("\n"),
    );
    log.info(lines.join("\n\n"));
  }
}
