import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Exit, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import type { SignatureEntry } from "../../domain/types";
import { absoluteProgram, withAbsolutePath } from "../absolute-path";
import { ALLOWED_SIGNERS_PATH } from "../ari-paths";
import { onInterrupt } from "../interrupts";
import { DECISION_NAMESPACE } from "./sign";

export type SignatureQuery = { allowedSigners: string | null; entry: SignatureEntry; where: string; at?: string };
export type SignatureCheck = { ok: boolean; reason: string };
export type MessageQuery = {
  allowedSigners: string;
  principal: string;
  namespace: string;
  message: string;
  signature: string;
  signersLabel: string;
  time: string | null;
};

const VERIFIER = "ssh-keygen";
const DIRECTORY_PREFIX = "ari-verify-";
const SIGNERS_FILE = "allowed_signers";
const SIGNATURE_FILE = "decision.sig";
const SUCCESS = 0;
const LINE_BREAK = /\r?\n/;
const TIME_SEPARATORS = /[-:T]/g;
const TIME_DIGITS = 14;
const UTC_ZONE = "UTC";

export async function verifySignature(query: SignatureQuery): Promise<SignatureCheck> {
  const { allowedSigners, at, entry, where } = query;
  if (allowedSigners === null) return { ok: false, reason: `${ALLOWED_SIGNERS_PATH} does not exist at ${where}` };
  const time = at === undefined ? null : verifyTime(at);
  if (at !== undefined && time === null) return { ok: false, reason: `the decision's time ${at} cannot be read` };
  const { payload: message, signature, signer: principal } = entry;
  const signersLabel = ALLOWED_SIGNERS_PATH;
  return verifyMessage({
    allowedSigners,
    message,
    namespace: DECISION_NAMESPACE,
    principal,
    signature,
    signersLabel,
    time,
  });
}

export async function verifyMessage(query: MessageQuery): Promise<SignatureCheck> {
  const { allowedSigners, message, namespace, principal, signature, signersLabel, time } = query;
  const verifier = requireVerifier();
  const directory = mkdtempSync(join(tmpdir(), DIRECTORY_PREFIX));
  const remove = (): void => rmSync(directory, { force: true, recursive: true });
  const release = onInterrupt(remove);
  try {
    const signers = join(directory, SIGNERS_FILE);
    const signatureFile = join(directory, SIGNATURE_FILE);
    writeFileSync(signers, allowedSigners);
    writeFileSync(signatureFile, signature);
    const timed = time === null ? [] : [`-Overify-time=${time}`];
    const argv = [verifier, "-Y", "verify", "-f", signers, "-I", principal, "-n", namespace];
    const child = Bun.spawn([...argv, "-s", signatureFile, ...timed], {
      env: { ...withAbsolutePath(process.env), TZ: UTC_ZONE },
      stderr: "pipe",
      stdin: new TextEncoder().encode(message),
      stdout: "pipe",
    });
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    if (exitCode === SUCCESS) return { ok: true, reason: "" };
    return { ok: false, reason: reasonOf(stderr, stdout, exitCode).replaceAll(signers, signersLabel) };
  } finally {
    release();
    remove();
  }
}

function requireVerifier(): string {
  const verifier = absoluteProgram(VERIFIER);
  if (verifier !== null) return verifier;
  throw new Exit(
    `${VERIFIER} is not on an absolute PATH entry, so ari cannot check signed decisions`,
    "Install OpenSSH 8.8 or later and put the directory of ssh-keygen on PATH as an absolute path",
    FAILURE_EXIT_CODE,
    { tag: "DecisionVerifierUnavailable" },
  );
}

function verifyTime(at: string): string | null {
  const time = Date.parse(at);
  if (Number.isNaN(time)) return null;
  return new Date(time).toISOString().replace(TIME_SEPARATORS, "").slice(0, TIME_DIGITS);
}

function reasonOf(stderr: string, stdout: string, exitCode: number): string {
  const lines = `${stderr}\n${stdout}`
    .split(LINE_BREAK)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  return lines.length === 0 ? `ssh-keygen exited with code ${exitCode}` : lines.join("; ");
}
