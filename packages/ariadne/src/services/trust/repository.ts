import { existsSync, mkdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { writeFileAtomically } from "@r5n/cli-core";
import { sha256Hex } from "../../domain/hash";
import { readList, readNonEmptyString, readObject, readRequired, ValidationError } from "../../domain/validate";
import { withLock } from "../record-lock";
import { trustDirectory } from "./record";

export type TrustedHash = { sha256: string; trustedAt: string; root: string };
export type RepositoryRecord = { v: 1; repository: string; trusted: TrustedHash[] };

export const REPOSITORY_RECORD_VERSION = 1;
export const MAX_TRUSTED_HASHES = 32;
export const TRUST_RECORD_MAX_BYTES = 65_536;

const REPOSITORIES_DIRECTORY = "repositories";
const RECORD_EXTENSION = ".json";
const LOCK_EXTENSION = ".lock";
const PRIVATE_MODE = 0o600;
const RECORD_KEYS = ["v", "repository", "trusted"] as const;
const ENTRY_KEYS = ["sha256", "trustedAt", "root"] as const;

export function repositoryRecordPath(repository: string): string {
  return join(trustDirectory(), REPOSITORIES_DIRECTORY, `${sha256Hex(repository)}${RECORD_EXTENSION}`);
}

export function trustedHashes(repository: string): TrustedHash[] {
  try {
    return readRecord(repository);
  } catch {
    return [];
  }
}

export function addTrustedHash(repository: string, entry: TrustedHash): TrustedHash[] {
  return underLock(repository, () => {
    const kept = trustedHashes(repository).filter((item) => item.sha256 !== entry.sha256);
    const trusted = [...kept, entry].slice(-MAX_TRUSTED_HASHES);
    writeRecord(repository, trusted);
    return trusted;
  });
}

export function removeTrustedHashes(repository: string, sha256: string | null): boolean {
  const path = repositoryRecordPath(repository);
  if (!existsSync(path)) return false;
  return underLock(repository, () => {
    const before = trustedHashes(repository);
    const trusted = sha256 === null ? [] : before.filter((item) => item.sha256 !== sha256);
    if (trusted.length === 0) {
      rmSync(path, { force: true });
      return true;
    }
    if (trusted.length === before.length) return false;
    writeRecord(repository, trusted);
    return true;
  });
}

export function parseRepositoryRecord(value: unknown, repository: string): TrustedHash[] {
  const record = readObject(value, "trust", RECORD_KEYS);
  if (record.v !== REPOSITORY_RECORD_VERSION) {
    throw new ValidationError(`trust.v must be ${REPOSITORY_RECORD_VERSION}`);
  }
  if (readRequired(record.repository, "trust.repository", readNonEmptyString) !== repository) {
    throw new ValidationError(`trust.repository must be ${repository}`);
  }
  return readRequired(record.trusted, "trust.trusted", (items, path) => readList(items, path, readEntry));
}

function readEntry(value: unknown, path: string): TrustedHash {
  const entry = readObject(value, path, ENTRY_KEYS);
  return {
    root: readRequired(entry.root, `${path}.root`, readNonEmptyString),
    sha256: readRequired(entry.sha256, `${path}.sha256`, readNonEmptyString),
    trustedAt: readRequired(entry.trustedAt, `${path}.trustedAt`, readNonEmptyString),
  };
}

function readRecord(repository: string): TrustedHash[] {
  const path = repositoryRecordPath(repository);
  const stats = statSync(path);
  if (!stats.isFile() || stats.size > TRUST_RECORD_MAX_BYTES) return [];
  return parseRepositoryRecord(JSON.parse(readFileSync(path, "utf8")), repository);
}

function writeRecord(repository: string, trusted: readonly TrustedHash[]): void {
  const path = repositoryRecordPath(repository);
  const record: RepositoryRecord = { repository, trusted: [...trusted], v: REPOSITORY_RECORD_VERSION };
  writeFileAtomically(path, `${JSON.stringify(record, null, 2)}\n`, { mode: PRIVATE_MODE });
}

function underLock<T>(repository: string, use: () => T): T {
  const path = repositoryRecordPath(repository);
  mkdirSync(join(trustDirectory(), REPOSITORIES_DIRECTORY), { recursive: true });
  return withLock(`${path}${LOCK_EXTENSION}`, `the trust record of ${repository}`, use);
}
