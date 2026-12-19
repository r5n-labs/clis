import type { AriConfig } from "../../domain/types";
import { absoluteProgram } from "../absolute-path";
import { ALLOWED_SIGNERS_PATH } from "../ari-paths";
import { type KeyWindow, keyListing, unreadableLine, windowText, workingSigners } from "../decisions/allowed-signers";
import { type SigningSetup, signingSetup } from "../decisions/git-signing";
import { requiresSigning } from "../decisions/policy";
import { DECISION_NAMESPACE } from "../decisions/sign";
import { SIGNING_COMMAND, SIGNING_NAME } from "../install/signing";
import { type DoctorCheck, fail, pass, warn } from "./result";

const VERIFIER = "ssh-keygen";
const PRESENCE_PREFIX = "sk-";
const CANNOT_DECIDE = "you cannot record decisions here";
const OFF =
  "decisions.signing is off: an agent that edits .ari/tasks can forge approvals, answers and accepted contracts";
const GIT_HINT =
  "git config --global gpg.format ssh && git config --global user.signingkey <key file>, with user.email set";
const LINE_HINT = `Fix the line in ${ALLOWED_SIGNERS_PATH} by hand, then run 'ari doctor' again`;
const WINDOW_HINT = `Set user.signingkey to a key that ${ALLOWED_SIGNERS_PATH} lists for now, or have a person change the line by hand`;
const OPENSSH_HINT = "Install OpenSSH 8.8 or later and put the directory of ssh-keygen on PATH as an absolute path";
const PRESENCE_HINT = "Use an sk- key, or add the key to ssh-agent with 'ssh-add -c' so each use is confirmed";
const DEFAULT_PROGRAM = "the default";

export async function checkSigning(root: string, config: AriConfig): Promise<DoctorCheck> {
  if (!requiresSigning(config)) return warn(SIGNING_NAME, OFF, SIGNING_COMMAND);
  const signers = workingSigners(root);
  if (signers === null) {
    return fail(SIGNING_NAME, `${ALLOWED_SIGNERS_PATH} is missing, but decisions.signing is required`, SIGNING_COMMAND);
  }
  const unreadable = unreadableLine(signers);
  if (unreadable !== null) {
    return fail(SIGNING_NAME, `line ${unreadable} of ${ALLOWED_SIGNERS_PATH} cannot be read`, LINE_HINT);
  }
  if (absoluteProgram(VERIFIER) === null) {
    return fail(
      SIGNING_NAME,
      `${VERIFIER} is not on an absolute PATH entry, so ari cannot check signed decisions`,
      OPENSSH_HINT,
    );
  }
  const result = await signingSetup(root);
  if (result.setup === null) return warn(SIGNING_NAME, `${CANNOT_DECIDE}: ${result.reason}`, GIT_HINT);
  const { setup } = result;
  const listing = keyListing(signers, setup.principal, setup.publicKey, Date.now());
  if (!listing.listed) {
    const { window } = listing;
    return window === null
      ? warn(SIGNING_NAME, `${CANNOT_DECIDE}: ${unlisted(setup)}`, SIGNING_COMMAND)
      : warn(SIGNING_NAME, `${CANNOT_DECIDE}: ${limited(setup, window)}`, WINDOW_HINT);
  }
  if (!setup.keyType.startsWith(PRESENCE_PREFIX)) {
    const detail = `your signing key (${setup.keyType}) needs no touch, so any process running as you, an agent included, can sign with it`;
    return warn(SIGNING_NAME, detail, PRESENCE_HINT);
  }
  return pass(SIGNING_NAME, signsAs(setup));
}

function unlisted({ fingerprint, keyType, principal }: SigningSetup): string {
  return `${ALLOWED_SIGNERS_PATH} does not list your key ${keyType} ${fingerprint} for ${principal} in the namespace ${DECISION_NAMESPACE}`;
}

function limited({ fingerprint, keyType, principal }: SigningSetup, window: KeyWindow): string {
  return `line ${window.line} of ${ALLOWED_SIGNERS_PATH} lists your key ${keyType} ${fingerprint} for ${principal} ${windowText(window)}`;
}

function signsAs({ fingerprint, keyType, principal, program, programScope }: SigningSetup): string {
  const scope = programScope === null ? DEFAULT_PROGRAM : `${programScope} git config`;
  return `signs as ${principal} with ${keyType} ${fingerprint} through ${program} (${scope}); the key asks for a touch unless it was made with no-touch-required`;
}
