import { type Cli, defineCli } from "@r5n/cli-core";
import { version } from "../package.json";
import { check, config, init, report, run, verify } from "./commands";

export function createArgusCli(): Cli {
  return defineCli({
    name: "Argus",
    bin: "argus",
    version,
    description: "Incremental, syntax-aware code reviews with decision models",
    commands: [init, config, check, run, report, verify],
    interactive: { clearOnStart: false },
  });
}
