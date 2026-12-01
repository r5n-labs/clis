import { bunPackageBuilder } from "@r5n/tools/builder";

const MAX_CLI_SIZE_KB = 448;
const MAX_STARTUP_MS = 80;
const MAX_RSS_MB = 50;

await bunPackageBuilder({
  entrypoints: ["./src/cli.ts"],
  maxRssMb: MAX_RSS_MB,
  maxSize: MAX_CLI_SIZE_KB,
  maxStartupMs: MAX_STARTUP_MS,
  packages: "bundle",
  target: "bun",
  type: "cli",
});
