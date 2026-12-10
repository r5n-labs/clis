import { Exit, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import type { AriConfig } from "../../domain/types";
import { readTrustRecord, trustKey, writeTrustRecord } from "./record";
import { type TrustedCommand, trustSubject } from "./subject";

export type TrustState = "trusted" | "untrusted" | "changed" | "not-required";
export type TrustStatus = {
  root: string;
  state: TrustState;
  sha256: string;
  trustedSha256: string | null;
  trustedAt: string | null;
  commands: TrustedCommand[];
};

export const TRUST_ENVIRONMENT_VARIABLE = "ARI_TRUST_CONFIG";

const ENVIRONMENT_OPT_IN = "1";

export function trustedByEnvironment(environment: NodeJS.ProcessEnv = process.env): boolean {
  return environment[TRUST_ENVIRONMENT_VARIABLE] === ENVIRONMENT_OPT_IN;
}

export function trustStatus(root: string, config: AriConfig): TrustStatus {
  const subject = trustSubject(root, config);
  const record = readTrustRecord(root);
  const state = stateOf(subject.commands.length, subject.sha256, record?.sha256 ?? null);
  return {
    commands: subject.commands,
    root: trustKey(root),
    sha256: subject.sha256,
    state,
    trustedAt: record?.trustedAt ?? null,
    trustedSha256: record?.sha256 ?? null,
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
  return { ...status, state: "trusted", trustedAt: record.trustedAt, trustedSha256: record.sha256 };
}

function stateOf(commands: number, current: string, trusted: string | null): TrustState {
  if (commands === 0) return "not-required";
  if (trusted === null) return "untrusted";
  return trusted === current ? "trusted" : "changed";
}
