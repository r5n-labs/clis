import { join } from "node:path";
import { enums, object, string } from "banditypes";
import { IMAGE_BUILDERS, type ImageRecord } from "./linux-oci";
import { IMAGE_ARCHES, type ImageArch } from "./pins";
import { readTrustedRecords } from "./trusted";

export type ImageVariant = ImageRecord["variant"];

export type RecordedImage = { path: string; record: ImageRecord };

export const IMAGES_DIR = "images";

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
  return readTrustedRecords(join(home, IMAGES_DIR), readRecord).sort((a, b) => (a.path < b.path ? -1 : 1));
}

function readRecord({ path, text }: { path: string; text: string }): RecordedImage | undefined {
  const record = recordSchema(JSON.parse(text)) as ImageRecord;
  const pinned = DIGEST_REFERENCE.test(record.reference) && record.reference.endsWith(`@${record.digest}`);
  return pinned && !Number.isNaN(Date.parse(record.builtAt)) ? { path, record } : undefined;
}
