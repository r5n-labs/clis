import type { RetiredCommand } from "@r5n/cli-core";
import { CLI_BIN } from "../constants";

export const MIGRATE_HINT = `Install @r5n/sisyphus@0.15 once to import changesets: bun add --global @r5n/sisyphus@0.15 && ${CLI_BIN} migrate`;

export const SISYPHUS_RETIRED: readonly RetiredCommand[] = [
  { path: "stone list", replacement: `${CLI_BIN} stone` },
  { path: "stone show", replacement: `${CLI_BIN} stone <id>` },
  { path: "stone edit", replacement: `${CLI_BIN} stone <id> --message <text>` },
  { path: "stone merge", replacement: `${CLI_BIN} stone <id> <id> --merge --message <text>` },
  { path: "stone delete", replacement: `${CLI_BIN} stone <id> --delete` },
  { path: "pr", replacement: `${CLI_BIN} version --from-pr --url <url>` },
  { path: "actions release-pr", replacement: `${CLI_BIN} roll --pr` },
  { path: "actions init", replacement: `${CLI_BIN} init --ci all` },
  { path: "actions", replacement: `${CLI_BIN} init --ci all` },
  { hint: MIGRATE_HINT, path: "migrate", replacement: `${CLI_BIN} version` },
];
