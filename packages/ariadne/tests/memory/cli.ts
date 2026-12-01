import { tmpdir } from "node:os";
import { join } from "node:path";
import { ConfigManager, defineCli } from "@r5n/cli-core";
import { memoryCommands } from "../../src/commands/memory";
import type { AriadneState } from "../../src/define-command";

const cli = defineCli({
  bin: "ari",
  commands: memoryCommands,
  config: new ConfigManager<AriadneState>(join(tmpdir(), "ari-memory-tests", "unused.json"), {}),
  name: "ARIADNE",
  version: "0.0.0-test",
});

await cli.main();
