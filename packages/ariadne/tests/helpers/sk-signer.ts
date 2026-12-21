import { appendFileSync, chmodSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type SkKey, skKeyFromPem, skKeyPem, skSignature } from "./sk-signature";

export type SkSignerFixture = { program: string; keyPath: string; key: SkKey };

export const SK_FLAGS_VARIABLE = "ARI_TEST_SK_FLAGS";
export const SK_OTHER_KEY_VARIABLE = "ARI_TEST_SK_OTHER_KEY";
export const SK_LOG_VARIABLE = "ARI_TEST_SK_LOG";

const SIGNER = import.meta.path;
const EXECUTABLE_MODE = 0o755;
const PRIVATE_MODE = 0o600;
const DEFAULT_FLAGS = 1;
const USAGE_EXIT = 2;

export function skSignerFixture(directory: string, key: SkKey, name = "sk-key"): SkSignerFixture {
  const keyPath = join(directory, name);
  writeFileSync(keyPath, skKeyPem(key), { mode: PRIVATE_MODE });
  writeFileSync(`${keyPath}.pub`, `${key.publicLine}\n`);
  const program = join(directory, "sk-signer");
  writeFileSync(program, `#!/bin/sh\nexec "${process.execPath}" --no-env-file --config=/dev/null "${SIGNER}" "$@"\n`);
  chmodSync(program, EXECUTABLE_MODE);
  return { key, keyPath, program };
}

export function writeOtherKey(directory: string, key: SkKey): string {
  const path = join(directory, "other-sk-key");
  writeFileSync(path, skKeyPem(key), { mode: PRIVATE_MODE });
  return path;
}

function optionAfter(argv: readonly string[], flag: string): string | undefined {
  const index = argv.indexOf(flag);
  return index === -1 ? undefined : argv[index + 1];
}

function signFromArguments(argv: readonly string[]): number {
  const namespace = optionAfter(argv, "-n");
  const keyFile = optionAfter(argv, "-f");
  const file = argv.at(-1);
  if (
    argv[0] !== "-Y" ||
    argv[1] !== "sign" ||
    namespace === undefined ||
    keyFile === undefined ||
    file === undefined
  ) {
    process.stderr.write(`sk-signer: unexpected arguments ${argv.join(" ")}\n`);
    return USAGE_EXIT;
  }
  const other = process.env[SK_OTHER_KEY_VARIABLE];
  const key = skKeyFromPem(readFileSync(other === undefined || other === "" ? keyFile : other, "utf8"));
  const message = readFileSync(file, "utf8");
  const flags = Number(process.env[SK_FLAGS_VARIABLE] ?? DEFAULT_FLAGS);
  const log = process.env[SK_LOG_VARIABLE];
  if (log !== undefined && log !== "") appendFileSync(log, `${JSON.stringify({ message, namespace })}\n`);
  process.stderr.write(`Confirm user presence for key ${key.keyType}\n`);
  writeFileSync(`${file}.sig`, skSignature({ flags, key, message, namespace }));
  return 0;
}

if (import.meta.main) process.exitCode = signFromArguments(process.argv.slice(2));
