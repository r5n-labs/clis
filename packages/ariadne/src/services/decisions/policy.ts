import { Exit } from "@r5n/cli-core";
import { parseConfig } from "../../domain/config";
import type { AriConfig, TaskRecord } from "../../domain/types";
import { CONFIG_PATH } from "../store";
import { fileAt } from "../task-history";
import { shortCommit } from "../verify/record-history";
import { signersAt, workingSigners } from "./allowed-signers";

export type DecisionPolicy = { required: boolean; label: string; signers: string | null };

const WORKING_TREE = "the working tree";

export async function decisionPolicy(root: string, config: AriConfig, record: TaskRecord): Promise<DecisionPolicy> {
  const { base } = record;
  if (base !== null && (await requiredAt(root, base))) {
    const label = `the base commit ${shortCommit(base)}`;
    return { label, required: true, signers: await signersAt(root, base) };
  }
  return { label: WORKING_TREE, required: requiresSigning(config), signers: workingSigners(root) };
}

export function requiresSigning(config: Pick<AriConfig, "decisions"> | null): boolean {
  return config?.decisions?.signing === "required";
}

async function requiredAt(root: string, commit: string): Promise<boolean> {
  const text = await fileAt(root, commit, CONFIG_PATH);
  if (text === null) return false;
  try {
    return requiresSigning(parseConfig(JSON.parse(text)));
  } catch (error) {
    if (error instanceof Exit || error instanceof SyntaxError) return false;
    throw error;
  }
}
