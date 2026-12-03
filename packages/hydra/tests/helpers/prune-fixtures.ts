import { mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type ImageRecord, imageRecordPath } from "../../src/images/linux-oci";
import { SLOT_LOGS_DIR } from "../../src/prune";
import { PRIVATE_FILE } from "./cli";

export const DAY_MS = 24 * 60 * 60 * 1000;
const PRIVATE_DIRECTORY = 0o700;

export function pruneFixtures(now: () => number) {
  const image = (home: string, hex: string, daysAgo: number, overrides: Partial<ImageRecord> = {}): ImageRecord => {
    const digest = `sha256:${hex.repeat(64)}`;
    const docker = overrides.variant === "docker" ? "-docker" : "";
    const record: ImageRecord = {
      arch: "arm64",
      builder: "container",
      builtAt: new Date(now() - daysAgo * DAY_MS).toISOString(),
      digest,
      kind: "linux",
      reference: `localhost/hydra/runner-linux${docker}@${digest}`,
      runner: "2.338.2",
      tag: `localhost/hydra/runner-linux${docker}:2.338.2-arm64`,
      variant: "plain",
      ...overrides,
    };
    mkdirSync(join(home, "images"), { recursive: true });
    writeFileSync(imageRecordPath(home, record.digest), JSON.stringify(record), { mode: PRIVATE_FILE });
    return record;
  };

  const slotLog = (home: string, name: string, daysAgo: number, content = "runner log\n"): string => {
    const directory = join(home, SLOT_LOGS_DIR);
    mkdirSync(directory, { mode: PRIVATE_DIRECTORY, recursive: true });
    const path = join(directory, name);
    writeFileSync(path, content, { mode: PRIVATE_FILE });
    const at = new Date(now() - daysAgo * DAY_MS);
    utimesSync(path, at, at);
    return path;
  };

  return { image, slotLog };
}
