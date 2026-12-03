import { lstatSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { writeFileAtomically } from "@r5n/cli-core";
import { array, object, string } from "banditypes";

export const SERVING_FILE = "serving.json";

const PRIVATE_FILE = 0o600;
const WRITABLE_BY_OTHERS = 0o022;
const servingSchema = object({ images: array(string()), startedAt: string() });

export function servingPath(home: string): string {
  return join(home, SERVING_FILE);
}

export function writeServingImages(home: string, images: readonly string[], now = new Date()): void {
  const content = { images: [...new Set(images)].sort(), startedAt: now.toISOString() };
  writeFileAtomically(servingPath(home), `${JSON.stringify(content, null, 2)}\n`, { mode: PRIVATE_FILE });
}

export function startServing(
  home: string,
  images: readonly string[],
  guestsCarriedOver: boolean,
  now = new Date(),
): string[] | undefined {
  const earlier = guestsCarriedOver ? readServingImages(home) : [];
  if (earlier === undefined) return undefined;
  const serving = [...new Set([...images, ...earlier])].sort();
  writeServingImages(home, serving, now);
  return serving;
}

export function stopServing(home: string, guestsRemain: boolean): void {
  if (!guestsRemain) clearServingImages(home);
}

export function clearServingImages(home: string): void {
  const path = servingPath(home);
  if (lstatSync(path, { throwIfNoEntry: false })?.isFile()) rmSync(path, { force: true });
}

export function readServingImages(home: string): string[] | undefined {
  const path = servingPath(home);
  const stats = lstatSync(path, { throwIfNoEntry: false });
  if (!stats) return [];
  if (!stats.isFile() || stats.uid !== process.getuid?.() || (stats.mode & WRITABLE_BY_OTHERS) !== 0) return undefined;
  try {
    return servingSchema(JSON.parse(readFileSync(path, "utf8"))).images;
  } catch {
    return undefined;
  }
}
