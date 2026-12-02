import { homedir } from "node:os";
import { join } from "node:path";
import { ConfigManager, defineCli } from "@r5n/cli-core";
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
  mcp,
  newTask,
  next,
  ready,
  resolve,
  review,
  run,
  scope,
  show,
  skills,
  snapshot,
  start,
  trust,
  uninstall,
} from "./commands";
import { memoryCommands } from "./commands/memory";
import type { AriadneState } from "./define-command";

const STATE_DIRECTORY = ".ari";
const STATE_FILE = "cli-state.json";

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
    mcp,
    skills,
    agents,
    trust,
  ],
  config: new ConfigManager<AriadneState>(join(homedir(), STATE_DIRECTORY, STATE_FILE), {}),
  description: "Task contracts, CLI-evaluated gates and tiered memory for coding agents",
  name: "Ariadne",
  version,
});

void cli.main();
