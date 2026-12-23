import { Exit, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { acceptCommand } from "../domain/commands";
import { doneChangeFields, hashContract, parseContract } from "../domain/contract";
import type { AriConfig, Contract, Task } from "../domain/types";
import { runGit } from "./repo";
import { contractFile } from "./store";
import { fileAt } from "./task-history";

export const FOLLOW_UP = `create a follow-up with 'ari task --new "<title>"'`;

const LINE_BREAK = "\n";
const GIT_SUCCESS = 0;
const GIT_FATAL = 128;

export async function requireDoneChange(
  root: string,
  config: AriConfig,
  task: Task,
  contractText: string,
): Promise<void> {
  const { contract, record } = task;
  const { id } = contract;
  const file = contractFile(id);
  const frozenHash = record.contractHash;
  if (frozenHash !== null && hashContract(contractText) === frozenHash) {
    throw new Exit(
      `The contract of done task "${id}" is the one it finished under, so there is no change to accept`,
      `Change its checks, invariants or criteria in ${file} first, or ${FOLLOW_UP} for other work`,
      FAILURE_EXIT_CODE,
      { tag: "DoneContractUnchanged" },
    );
  }
  const frozen = frozenHash === null ? null : await committedContract(root, id, frozenHash, config);
  if (frozen === null) {
    throw new Exit(
      `git holds no commit of the contract that done task "${id}" finished under, so the change cannot be compared with it`,
      `Commit the finished task with its contract, then change the contract and run '${acceptCommand(id)}' again, or ${FOLLOW_UP}`,
      FAILURE_EXIT_CODE,
      { tag: "DoneContractNotCommitted" },
    );
  }
  const changed = doneChangeFields(frozen, contract);
  if (changed.length === 0) return;
  throw new Exit(
    `Task "${id}" is done, so an accepted change may alter only its checks, invariants and criteria, but this one also changes ${changed.join(", ")}`,
    `Restore ${changed.join(", ")} in ${file}, and ${FOLLOW_UP} for that work`,
    FAILURE_EXIT_CODE,
    { tag: "DoneContractChangeRefused" },
  );
}

async function committedContract(root: string, id: string, hash: string, config: AriConfig): Promise<Contract | null> {
  const file = contractFile(id);
  const args = ["log", "--full-history", "--format=%H", "HEAD", "--", file];
  const log = await runGit(root, args, { allowedExitCodes: [GIT_SUCCESS, GIT_FATAL] });
  if (log.exitCode !== GIT_SUCCESS) return null;
  for (const commit of log.stdout.split(LINE_BREAK).filter((line) => line.length > 0)) {
    const text = await fileAt(root, commit, file);
    if (text === null || hashContract(text) !== hash) continue;
    try {
      return parseContract(id, text, config);
    } catch (error) {
      if (error instanceof Exit) return null;
      throw error;
    }
  }
  return null;
}
