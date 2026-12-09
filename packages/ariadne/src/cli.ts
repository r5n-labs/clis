import { defineCli } from "@r5n/cli-core";
import { version } from "../package.json";
import {
  agents,
  approve,
  check,
  doctor,
  done,
  hook,
  install,
  next,
  review,
  run,
  scope,
  task,
  uninstall,
} from "./commands";
import { memoryCommands } from "./commands/memory";
import { RETIRED_COMMANDS } from "./retired";
import { legacySuggestions } from "./services/suggest";

const { context, memory, note, verify } = memoryCommands;

const cli = defineCli({
  bin: "ari",
  commands: [
    next,
    task,
    check,
    done,
    approve,
    note,
    context,
    memory,
    install,
    uninstall,
    doctor,
    verify,
    run,
    review,
    agents,
    hook,
    scope,
  ],
  description: "Task contracts, CLI-evaluated gates and tiered memory for coding agents",
  name: "Ariadne",
  retired: RETIRED_COMMANDS,
  suggest: ({ cwd }) => legacySuggestions(cwd),
  version,
});

void cli.main();
