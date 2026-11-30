import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { dirname, join } from "node:path";
import { array, enums, fail, number, object, record, string } from "banditypes";
import type { PoolConfig } from "../config/pools";
import type { ScaleSetClient } from "../github/scaleset/client";
import { LEDGER_SUBDIR } from "../supervisor/ledger";

export type ScaleSetRecord = { id: number; labels: string[]; name: string; runnerGroupId: number };

export type ScaleSetRecords = Record<string, ScaleSetRecord>;

export type PoolScaleSet = { adopted: boolean; record: ScaleSetRecord };

export const SCALE_SET_RECORDS_FILE = "scalesets.json";
export const MAX_HOST_ID_LENGTH = 16;
export const DEFAULT_REPOSITORY_GROUP = "Default";

const RECORDS_VERSION = 1;
const PRIVATE_DIR = 0o700;
const PRIVATE_FILE = 0o600;
const WRITABLE_BY_OTHERS = 0o022;
const HOST_ID_PATTERN = /^[a-z0-9]+$/;
const NOT_HOST_ID = /[^a-z0-9]/g;

const recordSchema = object({
  id: number().map((value) => (Number.isSafeInteger(value) && value > 0 ? value : fail())),
  labels: array(string()),
  name: string(),
  runnerGroupId: number().map((value) => (Number.isSafeInteger(value) && value > 0 ? value : fail())),
});
const fileSchema = object({ scaleSets: record(recordSchema), v: enums([RECORDS_VERSION] as const) });

export class ScaleSetRecordsError extends Error {
  readonly _tag = "ScaleSetRecordsError";

  constructor(
    readonly path: string,
    detail: string,
  ) {
    super(`Scale set records ${path} ${detail}`);
    this.name = "ScaleSetRecordsError";
  }
}

export class ScaleSetLabelsError extends Error {
  readonly _tag = "ScaleSetLabelsError";

  constructor(
    readonly scaleSet: string,
    readonly id: number,
  ) {
    super(
      `The scale set ${scaleSet} (id ${id}) already exists with other labels; Hydra never changes a scale set's labels`,
    );
    this.name = "ScaleSetLabelsError";
  }
}

export function scaleSetRecordsPath(home: string): string {
  return join(home, LEDGER_SUBDIR, SCALE_SET_RECORDS_FILE);
}

export function isHostId(value: string): boolean {
  return value.length <= MAX_HOST_ID_LENGTH && HOST_ID_PATTERN.test(value);
}

export function defaultHostId(name = hostname()): string | undefined {
  const id = (name.split(".")[0] ?? "").toLowerCase().replace(NOT_HOST_ID, "").slice(0, MAX_HOST_ID_LENGTH);
  return id === "" ? undefined : id;
}

export function scaleSetName(fleet: string, pool: string, host: string): string {
  return `${fleet}-${pool}-${host}`;
}

export function readScaleSetRecords(home: string): ScaleSetRecords {
  const path = scaleSetRecordsPath(home);
  if (!existsSync(path)) return {};
  checkPrivate(dirname(path), "directory");
  checkPrivate(path, "file");
  try {
    return fileSchema(JSON.parse(readFileSync(path, "utf8"))).scaleSets;
  } catch {
    throw new ScaleSetRecordsError(path, "is not a valid scale set record file");
  }
}

export function writeScaleSetRecords(home: string, records: ScaleSetRecords): void {
  const path = scaleSetRecordsPath(home);
  mkdirSync(dirname(path), { mode: PRIVATE_DIR, recursive: true });
  checkPrivate(dirname(path), "directory");
  if (existsSync(path)) checkPrivate(path, "file");
  const staged = `${path}.${process.pid}.tmp`;
  rmSync(staged, { force: true });
  writeFileSync(staged, `${JSON.stringify({ scaleSets: records, v: RECORDS_VERSION }, null, 2)}\n`, {
    flag: "wx",
    mode: PRIVATE_FILE,
  });
  renameSync(staged, path);
}

function checkPrivate(path: string, kind: "directory" | "file"): void {
  const stats = lstatSync(path);
  const isKind = kind === "directory" ? stats.isDirectory() : stats.isFile();
  if (!isKind) throw new ScaleSetRecordsError(path, kind === "file" ? "is not a regular file" : "is not a directory");
  if (stats.uid !== process.getuid?.()) throw new ScaleSetRecordsError(path, "is not owned by the user running Hydra");
  if ((stats.mode & WRITABLE_BY_OTHERS) !== 0) throw new ScaleSetRecordsError(path, "can be written by other users");
}

export async function ensurePoolScaleSet(
  client: Pick<ScaleSetClient, "ensureScaleSet" | "getRunnerGroup">,
  pool: Pick<PoolConfig, "labels" | "runnerGroup">,
  name: string,
): Promise<PoolScaleSet> {
  const group = await client.getRunnerGroup(pool.runnerGroup ?? DEFAULT_REPOSITORY_GROUP);
  const { created, labelsMatch, scaleSet } = await client.ensureScaleSet({
    labels: pool.labels,
    name,
    runnerGroupId: group.id,
  });
  if (!labelsMatch) {
    throw new ScaleSetLabelsError(name, scaleSet.id);
  }
  return {
    adopted: !created,
    record: { id: scaleSet.id, labels: [...pool.labels], name: scaleSet.name, runnerGroupId: group.id },
  };
}
