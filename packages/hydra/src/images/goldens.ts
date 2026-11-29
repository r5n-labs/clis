import { randomBytes } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { enums, fail, object, optional, string } from "banditypes";
import { TartError } from "../drivers/tart/tool";
import type { GuestOs } from "../drivers/types";

export const GOLDEN_VARIANTS = ["general", "secret"] as const;

export type GoldenVariant = (typeof GOLDEN_VARIANTS)[number];

export const GOLDEN_STATUSES = ["candidate", "promoted", "previous"] as const;

export type GoldenStatus = (typeof GOLDEN_STATUSES)[number];

export type GoldenHashes = { config: string; disk: string };

export type GoldenRecord = {
  base: string;
  builtAt: string;
  guestOs: GuestOs;
  name: string;
  promotedAt?: string;
  runner: string;
  sha256: GoldenHashes;
  status: GoldenStatus;
  variant: GoldenVariant;
};

export type GoldenFailure = "approval" | "integrity" | "missing" | "state";

export type GoldenCheck = (image: string, secretBearing: boolean) => Promise<void>;

export class GoldenError extends Error {
  readonly _tag = "GoldenError";

  constructor(
    readonly reason: GoldenFailure,
    readonly golden: string,
    detail: string,
  ) {
    super(`Could not promote ${golden}: ${detail}`);
    this.name = "GoldenError";
  }
}

export const GOLDENS_DIR = "goldens";
export const GOLDEN_FILES = { config: "config.json", disk: "disk.img" } as const;
export const GOLDEN_CHECK_MS: Record<GoldenVariant, number> = { general: 24 * 60 * 60_000, secret: 60 * 60_000 };

const NAME_PATTERN = /^golden-(macos|linux)-(general|secret)-[0-9a-f]{12}$/;
const NAME_ID_BYTES = 6;
const RECORD_SUFFIX = ".json";
const PRIVATE_DIR = 0o700;
const PRIVATE_FILE = 0o600;
const WRITABLE_BY_OTHERS = 0o022;
const SHA256 = /^[0-9a-f]{64}$/;
const VMS_DIR = "vms";

const hashSchema = string().map((value) => (SHA256.test(value) ? value : fail()));
const recordSchema = object({
  base: string(),
  builtAt: string(),
  guestOs: enums(["linux", "macos"] as const),
  name: string(),
  promotedAt: string().or(optional()),
  runner: string(),
  sha256: object({ config: hashSchema, disk: hashSchema }),
  status: enums(GOLDEN_STATUSES),
  variant: enums(GOLDEN_VARIANTS),
});

export function goldenName(guestOs: GuestOs, variant: GoldenVariant): string {
  return `golden-${guestOs}-${variant}-${randomBytes(NAME_ID_BYTES).toString("hex")}`;
}

export function parseGoldenName(name: string): { guestOs: GuestOs; variant: GoldenVariant } | undefined {
  const match = NAME_PATTERN.exec(name);
  return match ? { guestOs: match[1] as GuestOs, variant: match[2] as GoldenVariant } : undefined;
}

export function variantFor(secretBearing: boolean): GoldenVariant {
  return secretBearing ? "secret" : "general";
}

export function readGoldens(home: string): GoldenRecord[] {
  const directory = join(home, GOLDENS_DIR);
  if (!existsSync(directory) || !trusted(directory, "directory")) return [];
  return readdirSync(directory)
    .filter((name) => name.endsWith(RECORD_SUFFIX))
    .flatMap((name) => readRecord(join(directory, name), name.slice(0, -RECORD_SUFFIX.length)))
    .sort((a, b) => Date.parse(b.builtAt) - Date.parse(a.builtAt));
}

export function promotedGolden(home: string, guestOs: GuestOs, variant: GoldenVariant): GoldenRecord | undefined {
  return readGoldens(home).find(
    (record) => record.status === "promoted" && record.guestOs === guestOs && record.variant === variant,
  );
}

export function writeGolden(home: string, record: GoldenRecord): void {
  const directory = join(home, GOLDENS_DIR);
  mkdirSync(directory, { mode: PRIVATE_DIR, recursive: true });
  const path = join(directory, `${record.name}${RECORD_SUFFIX}`);
  const staged = `${path}.${process.pid}.tmp`;
  try {
    writeFileSync(staged, `${JSON.stringify(record, null, 2)}\n`, { flag: "wx", mode: PRIVATE_FILE });
    renameSync(staged, path);
  } finally {
    rmSync(staged, { force: true });
  }
}

export async function hashGolden(store: string, name: string): Promise<GoldenHashes> {
  const directory = join(store, VMS_DIR, name);
  const [config, disk] = await Promise.all([
    hashFile(join(directory, GOLDEN_FILES.config)),
    hashFile(join(directory, GOLDEN_FILES.disk)),
  ]);
  return { config, disk };
}

export async function goldenIntact(store: string, record: GoldenRecord): Promise<boolean> {
  try {
    const hashes = await hashGolden(store, record.name);
    return hashes.config === record.sha256.config && hashes.disk === record.sha256.disk;
  } catch {
    return false;
  }
}

export function goldenChecker(home: string, store: string, now: () => number = Date.now): GoldenCheck {
  const checkedAt = new Map<string, number>();
  const pending = new Map<string, Promise<boolean>>();
  const refused = new Set<string>();
  const verify = (image: string, secretBearing: boolean): Promise<boolean> => {
    const running = pending.get(image);
    if (running) return running;
    const check = (async () => {
      const record = readGoldens(home).find((golden) => golden.name === image);
      const usable = record !== undefined && (!secretBearing || record.status === "promoted");
      return usable && (await goldenIntact(store, record));
    })().finally(() => pending.delete(image));
    pending.set(image, check);
    return check;
  };
  return async (image, secretBearing) => {
    const last = checkedAt.get(image);
    const fresh = last !== undefined && now() - last < GOLDEN_CHECK_MS[variantFor(secretBearing)];
    if (!refused.has(image) && fresh) return;
    if (refused.has(image) || !(await verify(image, secretBearing))) {
      refused.add(image);
      throw new TartError(
        "refused-config",
        "clone",
        image,
        secretBearing
          ? "the golden is no longer promoted or its disk no longer matches the hashes recorded at build"
          : "the golden is not recorded or its disk no longer matches the hashes recorded at build",
      );
    }
    checkedAt.set(image, now());
  };
}

export type Promotion = { approve?: string; home: string; name: string; now?: Date; store: string };

export async function promoteGolden(promotion: Promotion): Promise<GoldenRecord> {
  const { home, name } = promotion;
  const records = readGoldens(home);
  const record = records.find((candidate) => candidate.name === name);
  if (!record) throw new GoldenError("missing", name, "no golden of that name is recorded in this home");
  if (record.status === "promoted") throw new GoldenError("state", name, "it is already promoted");
  if (record.variant === "secret" && promotion.approve !== record.sha256.disk) {
    throw new GoldenError(
      "approval",
      name,
      "a golden for secret-bearing pools is promoted only with --approve and the SHA-256 of its disk",
    );
  }
  if (!(await goldenIntact(promotion.store, record))) {
    throw new GoldenError(
      "integrity",
      name,
      "its disk or configuration no longer matches the hashes recorded at build",
    );
  }
  const at = (promotion.now ?? new Date()).toISOString();
  for (const current of records) {
    const same = current.guestOs === record.guestOs && current.variant === record.variant;
    if (same && current.status === "promoted") writeGolden(home, { ...current, status: "previous" });
  }
  const promoted: GoldenRecord = { ...record, promotedAt: at, status: "promoted" };
  writeGolden(home, promoted);
  return promoted;
}

async function hashFile(path: string): Promise<string> {
  const hasher = new Bun.CryptoHasher("sha256");
  for await (const chunk of Bun.file(path).stream()) hasher.update(chunk);
  return hasher.digest("hex");
}

function readRecord(path: string, name: string): GoldenRecord[] {
  if (!trusted(path, "file")) return [];
  try {
    const record = recordSchema(JSON.parse(readFileSync(path, "utf8"))) as GoldenRecord;
    const valid =
      record.name === name &&
      parseGoldenName(name)?.guestOs === record.guestOs &&
      parseGoldenName(name)?.variant === record.variant &&
      !Number.isNaN(Date.parse(record.builtAt));
    return valid ? [record] : [];
  } catch {
    return [];
  }
}

function trusted(path: string, kind: "directory" | "file"): boolean {
  const stats = lstatSync(path);
  const isKind = kind === "directory" ? stats.isDirectory() : stats.isFile();
  return isKind && stats.uid === process.getuid?.() && (stats.mode & WRITABLE_BY_OTHERS) === 0;
}
