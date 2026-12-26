import type { DecisionSigner } from "../decisions/recording";
import { DECISION_NAMESPACE } from "../decisions/sign";
import { requireSignaturePresence, touched } from "../presence/challenge";

export function presenceSigner(signer: DecisionSigner, requireVerified: boolean, kept?: string): DecisionSigner {
  return {
    sign: async (decision) => {
      const signed = await touched(() => signer.sign(decision), kept);
      requireSignaturePresence(signed.entry.signature, DECISION_NAMESPACE, requireVerified, kept);
      return signed;
    },
    summary: signer.summary,
  };
}
