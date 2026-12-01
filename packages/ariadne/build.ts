import { bunPackageBuilder } from "@r5n/tools/builder";

const MAX_SIZE_KB = 265;
const MAX_STARTUP_MS = 60;
const MAX_RSS_MB = 48;

await bunPackageBuilder({
  entrypoints: ["./src/cli.ts"],
  maxRssMb: MAX_RSS_MB,
  maxSize: MAX_SIZE_KB,
  maxStartupMs: MAX_STARTUP_MS,
  packages: "bundle",
  target: "bun",
  type: "cli",
});
