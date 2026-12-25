import { Exit, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { compareStrings } from "../../domain/compare";
import type { AriConfig } from "../../domain/types";
import { mainCheckoutOf, repositoryDirectory, worktreeRoots } from "../git-locations";
import { readTrustRecord, removeTrustRecord, trustKey, writeTrustRecord } from "./record";
import { addTrustedHash, removeTrustedHashes, trustedHashes } from "./repository";
import { type TrustedCommand, trustSubject } from "./subject";

export type TrustState = "trusted" | "untrusted" | "changed" | "not-required";
export type TrustWithdrawal = { removed: boolean; repository: string | null };
export type TrustStatus = {
  root: string;
  repository: string | null;
  state: TrustState;
  sha256: string;
  trustedSha256: string | null;
  trustedAt: string | null;
  commands: TrustedCommand[];
};

type KnownHash = { sha256: string; trustedAt: string };

export const TRUST_ENVIRONMENT_VARIABLE = "ARI_TRUST_CONFIG";

const ENVIRONMENT_OPT_IN = "1";

export function trustedByEnvironment(environment: NodeJS.ProcessEnv = process.env): boolean {
  return environment[TRUST_ENVIRONMENT_VARIABLE] === ENVIRONMENT_OPT_IN;
}

export function trustStatus(root: string, config: AriConfig): TrustStatus {
  const subject = trustSubject(root, config);
  const repository = repositoryDirectory(root);
  const known = knownHashes(root, repository);
  const matching = known.filter((item) => item.sha256 === subject.sha256);
  const reported = newest(matching.length > 0 ? matching : known);
  const state = stateOf(subject.commands.length, known.length > 0, matching.length > 0);
  return {
    commands: subject.commands,
    repository,
    root: trustKey(root),
    sha256: subject.sha256,
    state,
    trustedAt: reported?.trustedAt ?? null,
    trustedSha256: reported?.sha256 ?? null,
  };
}

export function needsTrust(status: TrustStatus): boolean {
  return status.state === "untrusted" || status.state === "changed";
}

export function grantTrust(root: string, config: AriConfig, shown: TrustStatus): TrustStatus {
  const status = trustStatus(root, config);
  if (status.sha256 !== shown.sha256) {
    throw new Exit(
      "The commands that ari would run changed while they were shown, so ari trusts none of them",
      "Review them again with 'ari approve --config'",
      FAILURE_EXIT_CODE,
      { tag: "TrustedCommandsChanged" },
    );
  }
  if (status.state === "not-required") return status;
  const record = writeTrustRecord(root, shown.sha256);
  if (status.repository !== null) addTrustedHash(status.repository, record);
  return { ...status, state: "trusted", trustedAt: record.trustedAt, trustedSha256: record.sha256 };
}

export function withdrawTrust(root: string, sha256: string | null): TrustWithdrawal {
  const repository = repositoryDirectory(root);
  const own = trustKey(root);
  const fromRepository = repository !== null && removeTrustedHashes(repository, sha256);
  const fromRoot = removeTrustRecord(root);
  const fromOthers = (repository === null ? [] : worktreeRoots(repository))
    .filter((other) => trustKey(other) !== own && holds(readTrustRecord(other)?.sha256 ?? null, sha256))
    .map((other) => removeTrustRecord(other));
  return { removed: fromRepository || fromRoot || fromOthers.some(Boolean), repository };
}

function knownHashes(root: string, repository: string | null): KnownHash[] {
  const main = repository === null ? null : mainCheckoutOf(repository);
  const legacyRoots = main === null || trustKey(main) === trustKey(root) ? [root] : [root, main];
  const legacy = legacyRoots.flatMap((item) => {
    const record = readTrustRecord(item);
    return record === null ? [] : [record];
  });
  return [...(repository === null ? [] : trustedHashes(repository)), ...legacy];
}

function holds(recorded: string | null, sha256: string | null): boolean {
  return recorded !== null && (sha256 === null || recorded === sha256);
}

function newest(known: readonly KnownHash[]): KnownHash | null {
  return [...known].sort((left, right) => compareStrings(left.trustedAt, right.trustedAt)).at(-1) ?? null;
}

function stateOf(commands: number, anyTrusted: boolean, currentTrusted: boolean): TrustState {
  if (commands === 0) return "not-required";
  if (!anyTrusted) return "untrusted";
  return currentTrusted ? "trusted" : "changed";
}
