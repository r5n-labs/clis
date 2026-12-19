import { Exit, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { configProblem } from "../../domain/config";
import { escapeHidden } from "../../domain/visible-text";
import { ALLOWED_SIGNERS_PATH } from "../ari-paths";
import { keyListing, listsPrincipal, unreadableLine, windowText, workingSigners } from "../decisions/allowed-signers";
import type { SetupResult, SigningSetup } from "../decisions/git-signing";
import { requiresSigning } from "../decisions/policy";
import { DECISION_NAMESPACE } from "../decisions/sign";
import { visibleLine } from "../doctor/result";
import {
  type InstallAction,
  isJsonObject,
  jsonObjectText,
  parseJsonObject,
  plannedAction,
} from "../hooks/settings-file";
import { CONFIG_PATH, readConfig } from "../store";
import type { TargetReport } from "./types";

export type SigningChange = { file: string; key: string; action: InstallAction; detail: string };
export type SigningEdit = { writes: { file: string; next: string }[]; changes: SigningChange[] };

type Checked = { setup: SigningSetup; listed: boolean } | { refusal: Exit };

export const SIGNING_TARGET = "signing";
export const SIGNING_NAME = "decision signing";
export const SIGNING_COMMAND = "ari install --signing";
export const SIGNING_KEY = "decisions.signing";
export const SIGNING_QUESTION = "Require a signature on people's decisions?";
export const SIGNING_UPGRADE = "ari 0.10 rejects decisions in .ari/config.json: upgrade every copy of ari first";

const REQUIRED = "required";
const LINE_BREAK = "\n";
const UNSAFE_PRINCIPAL = /[\s,"*?!]|^#/;
const SETUP_HINT =
  "Set git up to sign with SSH as for signed commits (git config --global gpg.format ssh, git config --global user.signingkey <key file>, and user.email), then run 'ari install --signing' again";
const PRINCIPAL_HINT =
  "Set user.email to your plain address, without whitespace, commas, quotes or the pattern characters * ? !, then run 'ari install --signing' again";
const WINDOW_HINT = `A line with valid-before or valid-after limits that key on purpose, often to revoke it: set user.signingkey to a new key, or change the line in ${ALLOWED_SIGNERS_PATH} by hand, then run 'ari install --signing' again`;

export function signingEdit(signing: SetupResult, config: string | null, signers: string | null): SigningEdit {
  const checked = checkedSetup(signing, signers);
  if ("refusal" in checked) throw checked.refusal;
  const { listed, setup } = checked;
  const signersNext = listed ? (signers ?? "") : appendedSigner(signers, setup);
  const configNext = configText(config);
  return {
    changes: [
      {
        action: plannedAction(signers, signersNext),
        detail: keyDetail(setup),
        file: ALLOWED_SIGNERS_PATH,
        key: setup.principal,
      },
      { action: plannedAction(config, configNext), detail: REQUIRED, file: CONFIG_PATH, key: SIGNING_KEY },
    ],
    writes: [
      { file: ALLOWED_SIGNERS_PATH, next: signersNext },
      { file: CONFIG_PATH, next: configNext },
    ],
  };
}

export function signingOffer(setup: SigningSetup): string {
  const { fingerprint, keyType, principal } = setup;
  return visibleLine(
    `Signing lists ${keyType} ${fingerprint} of ${principal} in ${ALLOWED_SIGNERS_PATH} and sets ${SIGNING_KEY} to ${REQUIRED}`,
  );
}

export function usableSigning(signing: SetupResult, signers: string | null): SigningSetup | null {
  const checked = checkedSetup(signing, signers);
  return "refusal" in checked ? null : checked.setup;
}

export function signingProblem(root: string, row: Pick<TargetReport, "file" | "key">): string | null {
  if (row.file === CONFIG_PATH) return requiresSigning(readConfig(root)) ? null : `does not set ${SIGNING_KEY}`;
  const text = workingSigners(root);
  if (text === null) return "does not exist";
  const unreadable = unreadableLine(text);
  if (unreadable !== null) return `line ${unreadable} cannot be read`;
  return listsPrincipal(text, row.key ?? "") ? null : `lists no key for ${escapeHidden(row.key ?? "")}`;
}

export function signingDescription(row: Pick<TargetReport, "file" | "key">): string {
  if (row.file === CONFIG_PATH) return `${SIGNING_KEY} is ${REQUIRED}`;
  return `${ALLOWED_SIGNERS_PATH} lists ${escapeHidden(row.key ?? "")}`;
}

function checkedSetup(signing: SetupResult, signers: string | null): Checked {
  if (signing.setup === null) {
    return { refusal: unavailable(`git cannot sign with SSH here: ${visibleLine(signing.reason)}`, SETUP_HINT) };
  }
  const { setup } = signing;
  if (UNSAFE_PRINCIPAL.test(setup.principal)) {
    const message = `user.email "${visibleLine(setup.principal)}" cannot name you in ${ALLOWED_SIGNERS_PATH}`;
    return { refusal: unavailable(message, PRINCIPAL_HINT) };
  }
  const listing = keyListing(signers ?? "", setup.principal, setup.publicKey, Date.now());
  if (listing.listed || listing.window === null) return { listed: listing.listed, setup };
  const { keyType, fingerprint } = setup;
  const limit = `line ${listing.window.line} of ${ALLOWED_SIGNERS_PATH} lists your key ${keyType} ${fingerprint} ${windowText(listing.window)}`;
  return { refusal: unavailable(`${limit}, so ari will not list it again`, WINDOW_HINT) };
}

function appendedSigner(text: string | null, setup: SigningSetup): string {
  const before = text ?? "";
  const separator = before.length === 0 || before.endsWith(LINE_BREAK) ? "" : LINE_BREAK;
  return `${before}${separator}${setup.principal} namespaces="${DECISION_NAMESPACE}" ${setup.publicKey}${LINE_BREAK}`;
}

function configText(text: string | null): string {
  if (text === null) {
    throw new Exit(
      `${CONFIG_PATH} does not exist, so ari cannot require signed decisions`,
      "Run 'ari install' first; it creates .ari/config.json",
    );
  }
  const settings = parseJsonObject(CONFIG_PATH, text);
  const current = settings.decisions;
  const next = { ...settings, decisions: { ...(isJsonObject(current) ? current : {}), signing: REQUIRED } };
  const problem = configProblem(next);
  if (problem === null) return jsonObjectText(text, next);
  throw new Exit(
    `ari cannot require signed decisions: ${problem}`,
    `Fix ${CONFIG_PATH}, then run '${SIGNING_COMMAND}' again`,
    FAILURE_EXIT_CODE,
    { tag: "InvalidConfig" },
  );
}

function keyDetail({ fingerprint, keyScope, keyType }: SigningSetup): string {
  return `${keyType} ${fingerprint} (user.signingkey from the ${keyScope} git config)`;
}

function unavailable(message: string, hint: string): Exit {
  return new Exit(message, hint, FAILURE_EXIT_CODE, { tag: "InstallSigningUnavailable" });
}
