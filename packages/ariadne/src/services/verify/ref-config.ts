import { Exit, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { parseConfig } from "../../domain/config";
import type { AriConfig } from "../../domain/types";
import { CONFIG_PATH } from "../store";
import { fileAt } from "../task-history";

export type RefPolicy = { command: string; label: string };

export const REF_CONFIG_INVALID = "VerifyRefConfigInvalid";

export async function refConfig(
  root: string,
  target: string,
  { command, label }: RefPolicy,
): Promise<AriConfig | null> {
  const text = await fileAt(root, target, CONFIG_PATH);
  if (text === null) return null;
  try {
    return parseConfig(JSON.parse(text));
  } catch (error) {
    if (!(error instanceof Exit) && !(error instanceof SyntaxError)) throw error;
    throw new Exit(
      `the configuration at ${label} cannot be read: ${error.message}`,
      `Fix ${CONFIG_PATH} at ${label}, or pass a ref whose configuration parses, then run '${command}' again`,
      FAILURE_EXIT_CODE,
      { cause: error, tag: REF_CONFIG_INVALID },
    );
  }
}
