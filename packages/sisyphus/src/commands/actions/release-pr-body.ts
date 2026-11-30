import type { Package, Stone } from "../../domain";
import { buildReleasePrTitle as buildTitle } from "../../services";

export const RELEASE_BRANCH = "sisyphus/release";
export const RELEASE_PR_TITLE_PREFIX = "chore(release):";

export function buildReleasePrTitle(packages: readonly Package[]): string {
  return buildTitle(RELEASE_PR_TITLE_PREFIX, packages);
}

export function buildReleasePrBody(packages: readonly Package[], stones: readonly Stone[]): string {
  return [buildChangesSection(stones), buildPackagesSection(packages), buildStonesSection(stones), buildFooter()].join(
    "\n",
  );
}

function buildChangesSection(stones: readonly Stone[]): string {
  const lines = ["## Changes", ""];
  for (const stone of stones) {
    lines.push(`### ${stone.message}`, "");
    if (stone.commits && stone.commits.length > 0) {
      for (const commit of stone.commits) lines.push(`- ${commit.message} (\`${commit.hash}\`)`);
    } else if (stone.description) {
      lines.push(stone.description);
    }
    lines.push("");
  }
  return lines.join("\n");
}

function buildPackagesSection(packages: readonly Package[]): string {
  return ["## Packages", "", ...packages.map((pkg) => `- \`${pkg.name}\` ${pkg.version} → ${pkg.newVersion}`), ""].join(
    "\n",
  );
}

function buildStonesSection(stones: readonly Stone[]): string {
  return ["## Stones", "", ...stones.map((stone) => `- \`${stone.id}\`: ${stone.message}`), ""].join("\n");
}

function buildFooter(): string {
  return [
    "---",
    "*This PR was automatically created by [Sisyphus](https://github.com/r5n-labs/clis).*",
    "*Merging this PR will trigger the release workflow.*",
  ].join("\n");
}
