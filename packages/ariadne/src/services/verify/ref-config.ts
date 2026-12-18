import { Exit, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { parseVerifyPolicy, type VerifyPolicy } from "../../domain/config";
import { signersAt } from "../decisions/allowed-signers";
import { requiresSigning } from "../decisions/policy";
import { CONFIG_PATH } from "../store";
import { fileAt } from "../task-history";
import { shortCommit } from "./record-history";

export type RefPolicy = { command: string; label: string };
export type PolicySource = { command: string; ref: string | null };
export type RangePolicy = { label: string; requireTask: boolean; signing: boolean };

export const REF_CONFIG_INVALID = "VerifyRefConfigInvalid";

const LINE_BREAK = "\n";

export async function rangePolicy(
  root: string,
  commits: readonly string[],
  { command, ref }: PolicySource,
): Promise<RangePolicy> {
  const policies: (VerifyPolicy | null)[] = [];
  for (const commit of commits) {
    policies.push(await refConfig(root, commit, { command, label: ref ?? shortCommit(commit) }));
  }
  const everywhere = (holds: (policy: VerifyPolicy | null) => boolean): boolean =>
    policies.length > 0 && policies.every(holds);
  return {
    label: policyLabel(commits, ref),
    requireTask: everywhere((policy) => policy?.requireTask ?? false),
    signing: everywhere(requiresSigning),
  };
}

export function policyLabel(commits: readonly string[], ref: string | null): string {
  return ref ?? commits.map(shortCommit).join(" and ");
}

export async function rangeSigners(root: string, commits: readonly string[]): Promise<string | null> {
  const files: string[] = [];
  for (const commit of commits) {
    const text = await signersAt(root, commit);
    if (text !== null) files.push(text.endsWith(LINE_BREAK) || text.length === 0 ? text : `${text}${LINE_BREAK}`);
  }
  return files.length === 0 ? null : files.join("");
}

async function refConfig(root: string, target: string, { command, label }: RefPolicy): Promise<VerifyPolicy | null> {
  const text = await fileAt(root, target, CONFIG_PATH);
  if (text === null) return null;
  try {
    return parseVerifyPolicy(JSON.parse(text));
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
