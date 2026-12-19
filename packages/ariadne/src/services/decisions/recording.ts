import { Exit, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { withSignature } from "../../domain/record";
import type { AriConfig, DecisionKind, SignatureEntry, TaskRecord } from "../../domain/types";
import { ALLOWED_SIGNERS_PATH } from "../ari-paths";
import { readConfig, readTask } from "../store";
import { type SigningSetup, signingSetup } from "./git-signing";
import { decisionPayload } from "./payload";
import { type DecisionPolicy, decisionPolicy } from "./policy";
import { DECISION_NAMESPACE, signDecision } from "./sign";
import { verifySignature } from "./verify-signature";

export type SignedDecision = { payload: string; entry: SignatureEntry };
export type Decision = { prior: TaskRecord; applied: TaskRecord; kind: DecisionKind };
export type DecisionSigner = { summary: string; sign: (decision: Decision) => Promise<SignedDecision> };
export type AppliedDecision = { kind: DecisionKind; apply: (record: TaskRecord) => TaskRecord };
export type SigningInput = AppliedDecision & {
  root: string;
  config: AriConfig;
  record: TaskRecord;
  signer: DecisionSigner | null | undefined;
};

const SETUP_HINT =
  "Set git up to sign with SSH as for signed commits (gpg.format ssh, user.signingkey, user.email), then run the command again";

export async function decisionSigner(root: string, id: string): Promise<DecisionSigner | null> {
  const config = readConfig(root);
  const policy = await decisionPolicy(root, config, readTask(root, id, config).task.record);
  if (!policy.required) return null;
  const result = await signingSetup(root);
  if (result.setup === null) throw signingUnavailable(policy, `git cannot sign with SSH here: ${result.reason}`);
  return signerOf(policy, result.setup);
}

export async function signedDecision(input: SigningInput): Promise<SignedDecision | null> {
  const { config, kind, record, root, signer } = input;
  const decision: Decision = { applied: input.apply(record), kind, prior: record };
  if (signer !== null && signer !== undefined) return signer.sign(decision);
  const policy = await decisionPolicy(root, config, record);
  if (policy.required) throw signingUnavailable(policy, "nothing signed this decision");
  return null;
}

export function sealDecision(fresh: TaskRecord, signed: SignedDecision | null, decision: AppliedDecision): TaskRecord {
  const applied = decision.apply(fresh);
  if (signed === null) return applied;
  const { entry, payload } = signed;
  if (decisionPayload(applied, decision.kind, entry.signer, fresh) === payload) return withSignature(applied, entry);
  throw new Exit(
    `Task "${applied.id}" changed while the decision was signed, so nothing was recorded`,
    `Look at the task with 'ari task ${applied.id}', then run the command again`,
    FAILURE_EXIT_CODE,
    { tag: "ApproveTaskChanged" },
  );
}

function signerOf(policy: DecisionPolicy, setup: SigningSetup): DecisionSigner {
  const { fingerprint, keyType, principal, program } = setup;
  return {
    sign: async ({ applied, kind, prior }) => {
      const payload = decisionPayload(applied, kind, principal, prior);
      const signature = await signDecision(setup, payload);
      const at = applied.history.at(-1)?.at ?? "";
      const entry: SignatureEntry = { at, kind, payload, signature, signer: principal };
      const check = await verifySignature({ allowedSigners: policy.signers, entry, where: policy.label });
      if (check.ok) return { entry, payload };
      throw new Exit(
        `your signing key ${fingerprint} is not listed for ${principal} in ${ALLOWED_SIGNERS_PATH} of ${policy.label}: ${check.reason}`,
        `Ask a maintainer to add '${principal} namespaces="${DECISION_NAMESPACE}" ${setup.publicKey}' to ${ALLOWED_SIGNERS_PATH}, or sign with a listed key`,
        FAILURE_EXIT_CODE,
        { tag: "DecisionSignerNotAllowed" },
      );
    },
    summary: `Sign it with ${program} and the key ${keyType} ${fingerprint} as ${principal}.`,
  };
}

function signingUnavailable(policy: DecisionPolicy, detail: string): Exit {
  const message = `decisions.signing is required by ${policy.label}, but ${detail}`;
  return new Exit(message, SETUP_HINT, FAILURE_EXIT_CODE, { tag: "DecisionSigningUnavailable" });
}
