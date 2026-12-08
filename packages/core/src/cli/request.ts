import type { CommandShape } from "../command";
import { attempt } from "../util/errors";
import { parseCommandArgs, parseGlobalArgs, validateKnownArgs } from "../util/mri-utils";
import { leadingWords, walkCommands } from "./command-path";
import { COMMAND_GLOBAL_ARGS, GLOBAL_ARGS, HELP_ARGS, HELP_COMMAND } from "./global-args";
import { matchRetired, retiredWords } from "./retired";
import { optionScope, requestsJson } from "./route";
import type { RetiredCommand } from "./types";

export type RequestKind = "help" | "version" | "menu" | "command";

export type ResolvedRequest = { kind: RequestKind; path: readonly string[]; json: boolean };

export function resolveRequest(
  commands: readonly CommandShape[],
  argv: readonly string[],
  retired: readonly RetiredCommand[] = [],
): ResolvedRequest {
  const scope = optionScope(commands, argv);
  const json = requestsJson(scope);
  const request = (kind: RequestKind, path: readonly string[] = []): ResolvedRequest => ({ json, kind, path });
  const parsed = attempt(() => parseGlobalArgs(scope.options, GLOBAL_ARGS, COMMAND_GLOBAL_ARGS));
  if (!parsed) return request("command");

  const { command: name, flags, restArgs } = parsed;
  if (name === undefined) {
    if (flags.interactive && !flags.help && !flags.version) return request("menu");
    return request(flags.version && !flags.help ? "version" : "help");
  }

  const help = name === HELP_COMMAND;
  const words = help ? helpWords(restArgs) : [name, ...leadingWords(restArgs)];
  if (!words) return request("command");

  const misplaced = flags.interactive === true || flags.version === true;
  const kind = !misplaced && (help || flags.help === true) ? "help" : "command";
  const entry = matchRetired(retired, words);
  if (entry) return request(kind, retiredWords(entry));

  const [first, ...rest] = words;
  if (first === undefined) return request(kind);
  const walk = walkCommands(commands, first, help ? rest : restArgs);
  return request(walk.unknown === undefined ? kind : "command", walk.names);
}

function helpWords(tokens: string[]): string[] | undefined {
  return attempt(() => {
    const { args, rawPositionals } = parseCommandArgs(tokens, HELP_ARGS);
    validateKnownArgs(args, HELP_ARGS, "", tokens);
    return rawPositionals;
  });
}
