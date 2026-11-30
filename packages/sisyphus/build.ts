import { cp } from "node:fs/promises";
import { bunPackageBuilder } from "@r5n/tools/builder";

const MAX_CLI_SIZE_KB = 288;
const MAX_STARTUP_MS = 100;
const MAX_RSS_MB = 52;

await bunPackageBuilder({
  entrypoints: ["./src/cli.ts"],
  maxRssMb: MAX_RSS_MB,
  maxSize: MAX_CLI_SIZE_KB,
  maxStartupMs: MAX_STARTUP_MS,
  packages: "bundle",
  target: "bun",
  type: "cli",
});

await cp("src/commands/actions/templates", "dist/templates", { recursive: true });
