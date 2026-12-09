import { defineCli } from "@r5n/cli-core";
import { version } from "../package.json";
import {
  agents,
  amend,
  approve,
  block,
  check,
  doctor,
  done,
  hook,
  hooks,
  init,
  install,
  list,
  newTask,
  next,
  ready,
  resolve,
  review,
  run,
  scope,
  show,
  snapshot,
  start,
  trust,
  uninstall,
} from "./commands";
import { memoryCommands } from "./commands/memory";
import { RETIRED_COMMANDS } from "./retired";
import { legacySuggestions } from "./services/suggest";

const cli = defineCli({
  bin: "ari",
  commands: [
    init,
    install,
    uninstall,
    doctor,
    newTask,
    list,
    show,
    ready,
    start,
    next,
    check,
    done,
    amend,
    block,
    resolve,
    approve,
    snapshot,
    scope,
    ...memoryCommands,
    hooks,
    hook,
    run,
    review,
    agents,
    trust,
  ],
  description: "Task contracts, CLI-evaluated gates and tiered memory for coding agents",
  name: "Ariadne",
  retired: RETIRED_COMMANDS,
  suggest: ({ cwd }) => legacySuggestions(cwd),
  version,
});

void cli.main();
