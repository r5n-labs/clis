import { tmpdir } from "node:os";
import { join } from "node:path";
import { ConfigManager, createCommandFactory, defineCli } from "../../index";

const defineCommand = createCommandFactory();
const run = async () => {};

const cli = defineCli({
  bin: "tiers",
  commands: [
    defineCommand({ description: "Push changes", name: "push", run, tier: "internal" }),
    defineCommand({ description: "Pull changes", name: "pull", run }),
    defineCommand({ description: "Sync state", name: "sync", run, tier: "internal" }),
  ],
  config: new ConfigManager(join(tmpdir(), "r5n-core-tiers-missing", "config.json"), {}),
  name: "Tiers",
});

void cli.main();
