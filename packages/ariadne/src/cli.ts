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
  propose,
  review,
  run,
  scope,
  task,
  uninstall,
  update,
} from "./commands";
import { memoryCommands } from "./commands/memory";
import { RETIRED_COMMANDS } from "./retired";
import { suggestions } from "./services/suggest";

const { context, memory, note, verify } = memoryCommands;

const cli = defineCli({
  bin: "ari",
  commands: [
    next,
    task,
    check,
    done,
    approve,
    propose,
    note,
    context,
    memory,
    install,
    uninstall,
    doctor,
    update,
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
  suggest: ({ cwd }) => suggestions(cwd),
  version,
});

void cli.main();
