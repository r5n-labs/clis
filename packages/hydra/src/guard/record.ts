import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { array, boolean, enums, fail, number, object, optional, record, string } from "banditypes";
import { APPROVAL_POLICIES } from "../github/policy";
import { LEDGER_SUBDIR } from "../supervisor/ledger";
import { isMinted, type MintedRunners } from "./compare";
import type { GuardRunner, OrganisationScope, PoolSnapshot, RepositoryScope } from "./snapshot";

export type PoolBaseline = Omit<PoolSnapshot, "runners"> & { acceptedRunners: GuardRunner[] };

export type GuardRecord = { pools: Record<string, PoolBaseline>; recordedAt: string };

export const GUARD_RECORD_FILE = "guard.json";

const RECORD_VERSION = 1;
const PRIVATE_DIR = 0o700;
const PRIVATE_FILE = 0o600;
const WRITABLE_BY_OTHERS = 0o022;

const idSchema = number().map((value) => (Number.isSafeInteger(value) && value > 0 ? value : fail()));
const refSchema = object({ id: idSchema, name: string() });
const privateForkSchema = object({
  requireApproval: boolean(),
  runWorkflows: boolean(),
  sendSecrets: boolean(),
  sendWriteTokens: boolean(),
});
const forkSchema = object({
  approval: enums(APPROVAL_POLICIES).or(optional()),
  privateRepositories: privateForkSchema.or(optional()),
});
const groupSchema = object({
  allowsPublicRepositories: boolean(),
  default: boolean(),
  id: idSchema,
  name: string(),
  repositories: array(refSchema).or(optional()),
  restrictedToWorkflows: boolean(),
  selectedWorkflows: array(string()),
  visibility: string(),
});
const organisationSchema = object({
  group: groupSchema,
  groupName: string(),
  kind: enums(["org"] as const),
  org: string(),
}).map((scope): OrganisationScope => scope);
const repositorySchema = object({
  kind: enums(["repo"] as const),
  repository: string(),
  visibility: enums(["internal", "private", "public"] as const),
}).map((scope): RepositoryScope => scope);
const baselineSchema = object({
  acceptedRunners: array(refSchema),
  forkPolicy: forkSchema,
  scope: organisationSchema.or(repositorySchema),
  url: string(),
});
const fileSchema = object({ pools: record(baselineSchema), recordedAt: string(), v: enums([RECORD_VERSION] as const) });

export class GuardRecordError extends Error {
  readonly _tag = "GuardRecordError";

  constructor(
    readonly path: string,
    detail: string,
  ) {
    super(`Guard record ${path} ${detail}`);
    this.name = "GuardRecordError";
  }
}

export function guardRecordPath(home: string): string {
  return join(home, LEDGER_SUBDIR, GUARD_RECORD_FILE);
}

export function baselineOf(snapshot: PoolSnapshot, minted: MintedRunners): PoolBaseline {
  const { runners, ...rest } = snapshot;
  return { ...rest, acceptedRunners: runners.filter((runner) => !isMinted(minted, runner)) };
}

export function readGuardRecord(home: string): GuardRecord | undefined {
  const path = guardRecordPath(home);
  if (!existsSync(path)) return undefined;
  checkPrivate(dirname(path), "directory");
  checkPrivate(path, "file");
  let parsed: ReturnType<typeof fileSchema>;
  try {
    parsed = fileSchema(JSON.parse(readFileSync(path, "utf8")));
  } catch {
    throw new GuardRecordError(path, "is not a valid guard record");
  }
  if (Number.isNaN(Date.parse(parsed.recordedAt))) throw new GuardRecordError(path, "has no valid recording time");
  return { pools: parsed.pools, recordedAt: parsed.recordedAt };
}

export function writeGuardRecord(home: string, guard: GuardRecord): void {
  const path = guardRecordPath(home);
  mkdirSync(dirname(path), { mode: PRIVATE_DIR, recursive: true });
  checkPrivate(dirname(path), "directory");
  if (existsSync(path)) checkPrivate(path, "file");
  const staged = `${path}.${process.pid}.tmp`;
  rmSync(staged, { force: true });
  writeFileSync(staged, `${JSON.stringify({ ...guard, v: RECORD_VERSION }, null, 2)}\n`, {
    flag: "wx",
    mode: PRIVATE_FILE,
  });
  renameSync(staged, path);
}

function checkPrivate(path: string, kind: "directory" | "file"): void {
  const stats = lstatSync(path);
  const isKind = kind === "directory" ? stats.isDirectory() : stats.isFile();
  if (!isKind) throw new GuardRecordError(path, kind === "file" ? "is not a regular file" : "is not a directory");
  if (stats.uid !== process.getuid?.()) throw new GuardRecordError(path, "is not owned by the user running Hydra");
  if ((stats.mode & WRITABLE_BY_OTHERS) !== 0) throw new GuardRecordError(path, "can be written by other users");
}
