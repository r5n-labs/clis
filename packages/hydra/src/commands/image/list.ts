import { color, log } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
import { homeOf } from "../../home";
import { type GoldenRecord, readGoldens } from "../../images";

export type GoldenListing = { goldens: GoldenRecord[] };

export const imageList = defineCommand({
  name: "list",
  description: "List the Tart goldens this home recorded, with their state and disk hash",
  json: true,
  examples: ["hydra image list", "hydra image list --json"],
  run: async (ctx) => {
    const listing: GoldenListing = { goldens: readGoldens(homeOf(ctx.config)) };
    if (!ctx.json) log.info(listingText(listing));
    ctx.output.result(listing);
  },
});

function listingText({ goldens }: GoldenListing): string {
  if (goldens.length === 0) {
    return "No Tart goldens are recorded; build one with hydra image build macos --base <image@sha256:digest>";
  }
  return goldens
    .map((golden) =>
      [
        `${color.bold(golden.name)}  ${golden.status}`,
        color.dim(
          `  ${golden.guestOs} · ${golden.variant === "secret" ? "secret-bearing" : "general"} · built ${golden.builtAt}`,
        ),
        color.dim(`  base ${golden.base}`),
        color.dim(`  disk sha256 ${golden.sha256.disk}`),
      ].join("\n"),
    )
    .join("\n\n");
}
