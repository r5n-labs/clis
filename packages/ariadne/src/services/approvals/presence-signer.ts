import type { DecisionSigner } from "../decisions/recording";
import { DECISION_NAMESPACE } from "../decisions/sign";
import { requireSignaturePresence, touched } from "../presence/challenge";

export function presenceSigner(signer: DecisionSigner, requireVerified: boolean): DecisionSigner {
  return {
    sign: async (decision) => {
      const signed = await touched(() => signer.sign(decision));
      requireSignaturePresence(signed.entry.signature, DECISION_NAMESPACE, requireVerified);
      return signed;
    },
    summary: signer.summary,
  };
}
