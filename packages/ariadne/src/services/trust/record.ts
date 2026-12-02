import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { object, string } from "banditypes";
import { sha256Hex } from "../../domain/hash";

export type TrustRecord = { root: string; sha256: string; trustedAt: string };

const USER_STATE = ".ari";
const TRUST_DIRECTORY = "trust";
const RECORD_EXTENSION = ".json";
const PRIVATE_MODE = 0o600;
const recordSchema = object({ root: string(), sha256: string(), trustedAt: string() });

export function trustDirectory(): string {
  const home = process.env.HOME;
  return join(home === undefined || home === "" ? homedir() : home, USER_STATE, TRUST_DIRECTORY);
}

export function trustKey(root: string): string {
  try {
    return realpathSync(root);
  } catch {
    return root;
  }
}

export function readTrustRecord(root: string): TrustRecord | null {
  const key = trustKey(root);
  try {
    const record = recordSchema(JSON.parse(readFileSync(recordPath(key), "utf8")));
    return record.root === key ? record : null;
  } catch {
    return null;
  }
}

export function writeTrustRecord(root: string, sha256: string, now: Date = new Date()): TrustRecord {
  const key = trustKey(root);
  const record: TrustRecord = { root: key, sha256, trustedAt: now.toISOString() };
  const target = recordPath(key);
  const temporary = `${target}.${process.pid}.${randomUUID()}.tmp`;
  mkdirSync(trustDirectory(), { recursive: true });
  try {
    writeFileSync(temporary, `${JSON.stringify(record, null, 2)}\n`, { mode: PRIVATE_MODE });
    renameSync(temporary, target);
  } finally {
    rmSync(temporary, { force: true });
  }
  return record;
}

export function removeTrustRecord(root: string): boolean {
  const target = recordPath(trustKey(root));
  if (!existsSync(target)) return false;
  rmSync(target, { force: true });
  return true;
}

function recordPath(key: string): string {
  return join(trustDirectory(), `${sha256Hex(key)}${RECORD_EXTENSION}`);
}
