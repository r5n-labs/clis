import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Exit, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { withAbsolutePath } from "../absolute-path";
import { onInterrupt } from "../interrupts";
import type { SigningSetup } from "./git-signing";

export const DECISION_NAMESPACE = "ari-decision";

const DIRECTORY_PREFIX = "ari-sign-";
const DECISION_FILE = "decision";
const KEY_FILE = "key.pub";
const SIGNATURE_SUFFIX = ".sig";
const PRIVATE_FILE = 0o600;
const SUCCESS = 0;

export async function signDecision(setup: SigningSetup, payload: string): Promise<string> {
  const directory = mkdtempSync(join(tmpdir(), DIRECTORY_PREFIX));
  const remove = (): void => rmSync(directory, { force: true, recursive: true });
  const release = onInterrupt(remove);
  try {
    const message = join(directory, DECISION_FILE);
    writeFileSync(message, payload, { mode: PRIVATE_FILE });
    const keyFile = setup.literal ? literalKeyFile(directory, setup.publicKey) : setup.keyFile;
    const child = Bun.spawn([setup.program, "-Y", "sign", "-n", DECISION_NAMESPACE, "-f", keyFile, message], {
      env: withAbsolutePath(process.env),
      stderr: "pipe",
      stdin: "inherit",
      stdout: "ignore",
    });
    const [stderr, exitCode] = await Promise.all([copiedToStderr(child.stderr), child.exited]);
    const signature = `${message}${SIGNATURE_SUFFIX}`;
    if (exitCode !== SUCCESS || !existsSync(signature)) throw signingFailed(setup.program, stderr, exitCode);
    return readFileSync(signature, "utf8");
  } finally {
    release();
    remove();
  }
}

function literalKeyFile(directory: string, publicKey: string): string {
  const path = join(directory, KEY_FILE);
  writeFileSync(path, `${publicKey}\n`, { mode: PRIVATE_FILE });
  return path;
}

async function copiedToStderr(stream: ReadableStream<Uint8Array>): Promise<string> {
  const decoder = new TextDecoder();
  let text = "";
  for await (const chunk of stream) {
    process.stderr.write(chunk);
    text += decoder.decode(chunk, { stream: true });
  }
  return text + decoder.decode();
}

function signingFailed(program: string, stderr: string, exitCode: number): Exit {
  const reason = stderr.trim() || `it exited with code ${exitCode} and wrote no signature`;
  return new Exit(
    `${program} could not sign the decision: ${reason}`,
    "Check that the key in git's user.signingkey can sign (ssh-add -l lists a key held in ssh-agent), then run the command again",
    FAILURE_EXIT_CODE,
    { tag: "DecisionSigningFailed" },
  );
}
