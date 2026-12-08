import type { ArgDefinition } from "../command";
import { FAILURE_EXIT_CODE, SUCCESS_EXIT_CODE, USAGE_EXIT_CODE } from "../exit";

export const GLOBAL_ARGS = {
  help: { alias: "h", description: "Show help", type: "boolean" },
  interactive: { alias: "i", description: "Open interactive mode", type: "boolean" },
  version: { alias: "v", description: "Show version", type: "boolean" },
  json: { alias: "j", description: "Write one JSON document to stdout", type: "boolean" },
} as const satisfies Record<string, ArgDefinition>;

export const COMMAND_GLOBAL_ARGS = { help: GLOBAL_ARGS.help, json: GLOBAL_ARGS.json } as const;

export const HELP_ARGS = {
  ...COMMAND_GLOBAL_ARGS,
  all: { description: "Include internal commands", type: "boolean" },
} as const satisfies Record<string, ArgDefinition>;

export const HELP_COMMAND = "help";

export const EXIT_CODE_DESCRIPTIONS: Readonly<Record<number, string>> = {
  [SUCCESS_EXIT_CODE]: "success",
  [FAILURE_EXIT_CODE]: "failure",
  [USAGE_EXIT_CODE]: "usage error",
};
