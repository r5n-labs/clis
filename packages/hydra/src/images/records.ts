import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { enums, object, string } from "banditypes";
import { IMAGE_BUILDERS, type ImageRecord } from "./linux-oci";
import { IMAGE_ARCHES, type ImageArch } from "./pins";

export type ImageVariant = ImageRecord["variant"];

export type RecordedImage = { path: string; record: ImageRecord };

export const IMAGES_DIR = "images";

const RECORD_SUFFIX = ".json";
const WRITABLE_BY_OTHERS = 0o022;
const DIGEST_REFERENCE = /^[A-Za-z0-9][^\s@]*@sha256:[0-9a-f]{64}$/;

const recordSchema = object({
  arch: enums(IMAGE_ARCHES),
  builder: enums(IMAGE_BUILDERS),
  builtAt: string(),
  digest: string(),
  kind: enums(["linux"] as const),
  reference: string(),
  runner: string(),
  tag: string(),
  variant: enums(["docker", "plain"] as const),
});

export function latestImage(home: string, arch: ImageArch, variant: ImageVariant): ImageRecord | undefined {
  return imageRecords(home)
    .map((image) => image.record)
    .filter((record) => record.arch === arch && record.variant === variant)
    .sort((a, b) => Date.parse(b.builtAt) - Date.parse(a.builtAt))[0];
}

export function imageRecords(home: string): RecordedImage[] {
  const directory = join(home, IMAGES_DIR);
  if (!existsSync(directory) || !trusted(directory, "directory")) return [];
  return readdirSync(directory)
    .filter((name) => name.endsWith(RECORD_SUFFIX))
    .sort()
    .flatMap((name) => readRecord(join(directory, name)));
}

function readRecord(path: string): RecordedImage[] {
  if (!trusted(path, "file")) return [];
  try {
    const record = recordSchema(JSON.parse(readFileSync(path, "utf8"))) as ImageRecord;
    const pinned = DIGEST_REFERENCE.test(record.reference) && record.reference.endsWith(`@${record.digest}`);
    return pinned && !Number.isNaN(Date.parse(record.builtAt)) ? [{ path, record }] : [];
  } catch {
    return [];
  }
}

function trusted(path: string, kind: "directory" | "file"): boolean {
  const stats = lstatSync(path);
  const isKind = kind === "directory" ? stats.isDirectory() : stats.isFile();
  return isKind && stats.uid === process.getuid?.() && (stats.mode & WRITABLE_BY_OTHERS) === 0;
}
