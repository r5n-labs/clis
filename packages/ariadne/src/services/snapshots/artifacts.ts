import { readFileSync } from "node:fs";
import { join } from "node:path";
import { compareStrings } from "../../domain/compare";
import type { Pack } from "../../domain/types";
import { artifactFile } from "../gates";
import { entryAt, throughLink } from "../paths";
import { snapshotOf } from "../sleep-ledger";
import type { SnapshotArtifact } from "./types";

export type ArtifactRead = { artifact: SnapshotArtifact | null; warning: string | null };

export const ARTIFACT_LIMIT_BYTES = 1_048_576;

const DESIGNS_PREFIX = ".ari/designs/";

export function artifactPaths(pack: Pack, id: string): string[] {
  const paths = pack.stages.flatMap((stage) =>
    stage.gates.flatMap((gate) => (gate.kind === "artifact" ? [artifactFile(gate.path, id)] : [])),
  );
  return [...new Set(paths)].sort(compareStrings);
}

export function isRestorablePath(path: string): boolean {
  return path.startsWith(DESIGNS_PREFIX);
}

export function readArtifact(root: string, path: string): ArtifactRead {
  const stats = entryAt(join(root, path));
  if (stats === null) return { artifact: null, warning: null };
  if (stats.isSymbolicLink() || throughLink(root, path)) {
    return skipped(path, "it is a symbolic link or lies behind one");
  }
  if (!stats.isFile()) return skipped(path, "it is not a regular file");
  if (stats.size > ARTIFACT_LIMIT_BYTES) return skipped(path, `it is larger than ${ARTIFACT_LIMIT_BYTES} bytes`);
  return { artifact: { file: snapshotOf(readFileSync(join(root, path))), path }, warning: null };
}

function skipped(path: string, reason: string): ArtifactRead {
  return { artifact: null, warning: `${path} was not captured: ${reason}` };
}
