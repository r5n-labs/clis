import { existsSync, lstatSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { attempt } from "@r5n/cli-core";
import { type ImageRecord, isLinuxImageRecord } from "../images/linux-oci";
import { imageRecords, type RecordedImage } from "../images/records";

export type KeptReason = "current" | "previous" | "serving" | "serving-unknown";

export type KeptImage = { reason: KeptReason; record: ImageRecord };

export type SlotLog = { bytes: number; modifiedAt: number; name: string; path: string };

export type PrunePlan = { images: RecordedImage[]; kept: KeptImage[]; logs: SlotLog[]; notes: string[] };

export type PruneScope = {
  fleet: string | undefined;
  home: string;
  now: number;
  serving: readonly string[] | undefined;
};

export const SLOT_LOGS_DIR = "slot-logs";
export const SLOT_LOG_MAX_AGE_DAYS = 14;

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const LOG_SUFFIX = ".log";
const SLOT_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const WRITABLE_BY_OTHERS = 0o022;
const KEPT_BY_AGE: readonly KeptReason[] = ["current", "previous"];

export function planPrune(scope: PruneScope): PrunePlan {
  const plan: PrunePlan = { images: [], kept: [], logs: [], notes: [] };
  planImages(scope, plan);
  planLogs(scope, plan);
  return plan;
}

function planImages(scope: PruneScope, plan: PrunePlan): void {
  const lines = new Map<string, RecordedImage[]>();
  for (const image of imageRecords(scope.home)) {
    if (!isLinuxImageRecord(image.record)) continue;
    const key = lineOf(image.record);
    lines.set(key, [...(lines.get(key) ?? []), image]);
  }
  if (scope.serving === undefined && lines.size > 0) {
    plan.notes.push("The images hydra serve uses could not be read, so every image is kept");
  }
  for (const images of lines.values()) {
    const newest = images.sort((a, b) => Date.parse(b.record.builtAt) - Date.parse(a.record.builtAt));
    for (const [index, image] of newest.entries()) {
      const reason = keptReason(index, image.record, scope.serving);
      if (reason) plan.kept.push({ reason, record: image.record });
      else plan.images.push(image);
    }
  }
}

function keptReason(
  index: number,
  record: ImageRecord,
  serving: readonly string[] | undefined,
): KeptReason | undefined {
  const byAge = KEPT_BY_AGE[index];
  if (byAge) return byAge;
  if (serving === undefined) return "serving-unknown";
  return serving.includes(record.reference) ? "serving" : undefined;
}

function lineOf(record: ImageRecord): string {
  return [record.kind, record.builder, record.arch, record.variant].join("/");
}

function planLogs(scope: PruneScope, plan: PrunePlan): void {
  if (scope.fleet === undefined) return;
  const directory = join(scope.home, SLOT_LOGS_DIR);
  if (!existsSync(directory)) return;
  if (!ownPrivate(directory, "directory")) {
    plan.notes.push(`${directory} is not a directory that only this user can write, so no slot log is pruned`);
    return;
  }
  const prefix = `hydra-${scope.fleet}-`;
  const oldest = scope.now - SLOT_LOG_MAX_AGE_DAYS * MS_PER_DAY;
  for (const name of readdirSync(directory).sort()) {
    if (!isSlotLog(name, prefix)) continue;
    const path = join(directory, name);
    const stats = lstatOrUndefined(path);
    if (!stats?.isFile() || !ownPrivate(path, "file") || stats.mtimeMs > oldest) continue;
    plan.logs.push({ bytes: stats.size, modifiedAt: stats.mtimeMs, name, path });
  }
}

export function isSlotLog(name: string, prefix: string): boolean {
  if (!name.startsWith(prefix) || !name.endsWith(LOG_SUFFIX)) return false;
  return SLOT_ID.test(name.slice(prefix.length, -LOG_SUFFIX.length));
}

function ownPrivate(path: string, kind: "directory" | "file"): boolean {
  const stats = lstatOrUndefined(path);
  if (!stats) return false;
  const isKind = kind === "directory" ? stats.isDirectory() : stats.isFile();
  return isKind && stats.uid === process.getuid?.() && (stats.mode & WRITABLE_BY_OTHERS) === 0;
}

function lstatOrUndefined(path: string) {
  return attempt(() => lstatSync(path));
}
