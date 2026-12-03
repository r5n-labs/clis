import { rename } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { parseNpmPackOutput } from "./npm-pack-output";

type PackedPackageIdentity = { name: string; version: string };

const TAR_BLOCK_SIZE = 512;
const TAR_NAME_LENGTH = 100;
const TAR_SIZE_OFFSET = 124;
const TAR_SIZE_LENGTH = 12;
const TAR_PREFIX_OFFSET = 345;
const TAR_PREFIX_LENGTH = 155;
const PACKED_MANIFEST_PATH = "package/package.json";

export async function packNpmArtifact(packageDirectory: string, artifactPath: string): Promise<PackedPackageIdentity> {
  const artifactDirectory = dirname(artifactPath);
  const result = await Bun.$`npm pack --ignore-scripts --json --pack-destination ${artifactDirectory}`
    .cwd(packageDirectory)
    .quiet();
  const packed = parseNpmPackOutput(result.stdout.toString());
  if (
    typeof packed?.filename !== "string" ||
    !packed.filename ||
    typeof packed.name !== "string" ||
    !packed.name ||
    typeof packed.version !== "string" ||
    !packed.version
  ) {
    throw new Error("npm pack did not return a valid artifact identity");
  }

  const generatedPath = resolve(artifactDirectory, packed.filename);
  const artifactRelativePath = relative(artifactDirectory, generatedPath);
  if (
    artifactRelativePath === ".." ||
    artifactRelativePath.startsWith(`..${sep}`) ||
    isAbsolute(artifactRelativePath)
  ) {
    throw new Error("npm pack returned an artifact outside the destination directory");
  }
  if (generatedPath !== resolve(artifactPath)) await rename(generatedPath, artifactPath);
  return { name: packed.name, version: packed.version };
}

export async function readPackedManifest(artifactPath: string): Promise<string> {
  const compressed = new Uint8Array(await Bun.file(artifactPath).arrayBuffer());
  const archive = Bun.gunzipSync(compressed);
  const decoder = new TextDecoder();

  for (let offset = 0; offset + TAR_BLOCK_SIZE <= archive.length; ) {
    const name = readTarString(archive, offset, TAR_NAME_LENGTH, decoder);
    if (!name) break;
    const prefix = readTarString(archive, offset + TAR_PREFIX_OFFSET, TAR_PREFIX_LENGTH, decoder);
    const path = prefix ? `${prefix}/${name}` : name;
    const sizeText = readTarString(archive, offset + TAR_SIZE_OFFSET, TAR_SIZE_LENGTH, decoder).trim();
    const size = Number.parseInt(sizeText, 8);
    if (!Number.isSafeInteger(size) || size < 0) throw new Error(`Invalid tar entry size for ${path}`);
    const contentOffset = offset + TAR_BLOCK_SIZE;
    const contentEnd = contentOffset + size;
    if (contentEnd > archive.length) throw new Error(`Truncated tar entry for ${path}`);
    if (path === PACKED_MANIFEST_PATH) return decoder.decode(archive.subarray(contentOffset, contentEnd));
    offset = contentOffset + Math.ceil(size / TAR_BLOCK_SIZE) * TAR_BLOCK_SIZE;
  }

  throw new Error("Packed artifact does not contain package/package.json");
}

function readTarString(archive: Uint8Array, offset: number, length: number, decoder: TextDecoder): string {
  const field = archive.subarray(offset, offset + length);
  const terminator = field.indexOf(0);
  return decoder.decode(terminator < 0 ? field : field.subarray(0, terminator));
}

export function sameJsonDocument(first: string, second: string): boolean {
  return JSON.stringify(canonicalizeJson(JSON.parse(first))) === JSON.stringify(canonicalizeJson(JSON.parse(second)));
}

function canonicalizeJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalizeJson);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => [key, canonicalizeJson(entry)]),
  );
}
