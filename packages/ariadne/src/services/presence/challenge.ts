import { Exit } from "@r5n/cli-core";
import { isTrustedScope, type SigningSetup, signingSetup } from "../decisions/git-signing";
import { signMessage } from "../decisions/sign";
import { sshsigEvidence } from "../decisions/sshsig";
import { verifyMessage } from "../decisions/verify-signature";
import { NOTHING_RECORDED, notConfirmed, presenceMissing } from "./types";

export type PresenceKey = { setup: SigningSetup; reason: null } | { setup: null; reason: string };

export const PRESENCE_NAMESPACE = "ari-presence";

const SK_PREFIX = "sk-";
const NONCE_BYTES = 32;
const HEX_RADIX = 16;
const HEX_DIGITS = 2;
const CHALLENGE_VERSION = "v1";
const SIGNERS_LABEL = "your configured signing key";
const SIGNING_FAILED = "DecisionSigningFailed";

export async function presenceKey(root: string): Promise<PresenceKey> {
  const { reason, setup } = await signingSetup(root);
  if (setup === null) return { reason: `git cannot sign with SSH here: ${reason}`, setup: null };
  if (!isTrustedScope(setup.keyScope)) {
    return {
      reason: `user.signingkey is set in the ${setup.keyScope} git config; a presence key must come from your global or system git config`,
      setup: null,
    };
  }
  if (!setup.keyType.startsWith(SK_PREFIX)) {
    return { reason: `the signing key is ${setup.keyType}, not a security key (${SK_PREFIX}…)`, setup: null };
  }
  return { reason: null, setup };
}

export function presenceChallenge(digest: string): string {
  const nonce = Array.from(crypto.getRandomValues(new Uint8Array(NONCE_BYTES)), (byte) =>
    byte.toString(HEX_RADIX).padStart(HEX_DIGITS, "0"),
  ).join("");
  return `${PRESENCE_NAMESPACE} ${CHALLENGE_VERSION}\ndigest ${digest}\nnonce ${nonce}\n`;
}

export async function confirmWithKey(
  setup: SigningSetup,
  digest: string,
  requireVerified: boolean,
  kept: string = NOTHING_RECORDED,
): Promise<void> {
  const message = presenceChallenge(digest);
  const signature = await touched(() => signMessage(setup, PRESENCE_NAMESPACE, message, "presence challenge"), kept);
  const allowedSigners = `${PRESENCE_NAMESPACE} namespaces="${PRESENCE_NAMESPACE}" ${setup.publicKey}\n`;
  const check = await verifyMessage({
    allowedSigners,
    message,
    namespace: PRESENCE_NAMESPACE,
    principal: PRESENCE_NAMESPACE,
    signature,
    signersLabel: SIGNERS_LABEL,
    time: null,
  });
  if (!check.ok) {
    throw presenceMissing(`the challenge signature does not verify against ${SIGNERS_LABEL}: ${check.reason}`, kept);
  }
  requireSignaturePresence(signature, PRESENCE_NAMESPACE, requireVerified, kept);
}

export function requireSignaturePresence(
  signature: string,
  namespace: string,
  requireVerified: boolean,
  kept: string = NOTHING_RECORDED,
): void {
  const { error, evidence } = sshsigEvidence(signature);
  if (error !== null) throw presenceMissing(`the signature cannot be read: ${error}`, kept);
  if (evidence.namespace !== namespace) {
    throw presenceMissing(`the signature is for the namespace ${evidence.namespace}, not ${namespace}`, kept);
  }
  if (evidence.sk === null) throw presenceMissing(`the ${evidence.keyType} key is not a security key`, kept);
  if (!evidence.sk.userPresent) {
    throw presenceMissing("the user-presence flag is clear, so the key was not touched", kept);
  }
  if (requireVerified && !evidence.sk.userVerified) {
    throw presenceMissing("the user-verified flag is clear, but a PIN or biometric check is required", kept);
  }
}

export async function touched<T>(sign: () => Promise<T>, kept: string = NOTHING_RECORDED): Promise<T> {
  try {
    return await sign();
  } catch (error) {
    if (error instanceof Exit && error._tag === SIGNING_FAILED) throw notConfirmed("key", error.message, kept);
    throw error;
  }
}
