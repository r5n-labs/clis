import { UsageError } from "@r5n/cli-core";
import { CLI_BIN } from "../../constants";

export const MINIMUM_MERGE_COUNT = 2;

export type StoneArgs = { delete: boolean; merge: boolean; message?: string; verbose: boolean };

export type StoneMode =
  | { kind: "list"; verbose: boolean }
  | { kind: "show"; id: string }
  | { kind: "edit"; id: string; message: string }
  | { kind: "merge"; ids: readonly string[]; message?: string; delete: boolean }
  | { kind: "delete"; ids: readonly string[] }
  | { kind: "pick"; action: PickAction; message?: string; delete: boolean };

export type PickAction = "any" | "delete" | "edit" | "merge";

const USAGE_HINT = `Run "${CLI_BIN} stone --help" for usage.`;

export type PromptAbility = { canPick: boolean; canPrompt: boolean };

export function resolveStoneMode(ids: readonly string[], args: StoneArgs, ability: PromptAbility): StoneMode {
  rejectRepeatedIds(ids);
  rejectVerboseWithAction(ids, args);
  const message = normaliseMessage(args.message);

  if (ids.length === 0) return resolveWithoutIds(args, message, ability.canPick);
  if (args.merge) return resolveMerge(ids, args, message, ability.canPrompt);
  if (args.delete) return resolveDelete(ids, message);

  const [id, ...others] = ids;
  if (id === undefined) throw new Error("Expected a stone id");
  if (others.length > 0) {
    throw new UsageError(
      `Several stone ids need --merge or --delete: ${ids.join(", ")}`,
      `Pass one id to show or edit it, or add --merge or --delete. ${USAGE_HINT}`,
    );
  }
  return message === undefined ? { id, kind: "show" } : { id, kind: "edit", message };
}

function rejectRepeatedIds(ids: readonly string[]): void {
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) throw new UsageError(`Stone id given twice: ${id}`, "Pass each stone id once");
    seen.add(id);
  }
}

function rejectVerboseWithAction(ids: readonly string[], args: StoneArgs): void {
  if (!args.verbose) return;

  const conflicts = [
    ids.length > 0 ? "stone ids" : undefined,
    args.delete ? "--delete" : undefined,
    args.merge ? "--merge" : undefined,
    args.message !== undefined ? "--message" : undefined,
  ].filter((conflict): conflict is string => conflict !== undefined);
  if (conflicts.length === 0) return;

  throw new UsageError(
    `--verbose cannot be combined with ${conflicts.join(", ")}`,
    `--verbose only adds descriptions to the list of pending stones: run "${CLI_BIN} stone --verbose"`,
  );
}

function normaliseMessage(message: string | undefined): string | undefined {
  if (message === undefined) return undefined;

  const trimmed = message.trim();
  if (!trimmed) throw new UsageError("--message cannot be blank", "Pass the new stone message as --message <text>");
  return trimmed;
}

function resolveWithoutIds(args: StoneArgs, message: string | undefined, canPick: boolean): StoneMode {
  const flag = args.merge ? "--merge" : args.delete ? "--delete" : message === undefined ? undefined : "--message";
  if (flag === undefined) {
    return canPick && !args.verbose
      ? { action: "any", delete: false, kind: "pick" }
      : { kind: "list", verbose: args.verbose };
  }

  if (flag === "--delete" && message !== undefined) rejectMessageWithDelete();
  if (!canPick) {
    const example = flag === "--message" ? "--message <text>" : flag;
    throw new UsageError(
      `${flag} needs stone ids outside a terminal`,
      `Pass the ids, for example "${CLI_BIN} stone <id> ${example}"; list them with "${CLI_BIN} stone"`,
    );
  }

  const action: PickAction = args.merge ? "merge" : args.delete ? "delete" : "edit";
  return { action, delete: args.delete, kind: "pick", message };
}

function resolveMerge(
  ids: readonly string[],
  args: StoneArgs,
  message: string | undefined,
  canPrompt: boolean,
): StoneMode {
  if (ids.length < MINIMUM_MERGE_COUNT) {
    throw new UsageError(
      `--merge needs at least ${MINIMUM_MERGE_COUNT} stone ids, got ${ids.length}`,
      `Pass the stones to merge, for example "${CLI_BIN} stone <id> <id> --merge --message <text>"`,
    );
  }
  if (message === undefined && !canPrompt) {
    throw new UsageError(
      "--merge needs --message outside a terminal",
      "Pass the merged stone's message as --message <text>",
    );
  }
  return { delete: args.delete, ids, kind: "merge", message };
}

function resolveDelete(ids: readonly string[], message: string | undefined): StoneMode {
  if (message !== undefined) rejectMessageWithDelete();
  return { ids, kind: "delete" };
}

function rejectMessageWithDelete(): never {
  throw new UsageError(
    "--message cannot be combined with --delete alone",
    "Add --merge to merge the stones under the new message before deleting the originals",
  );
}
