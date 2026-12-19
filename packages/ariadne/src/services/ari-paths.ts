import { basename } from "node:path";
import { matchesAny } from "../domain/glob";
import { INSTRUCTION_IDS } from "../domain/ids";
import type { Pack } from "../domain/types";
import { artifactFile } from "./artifact-gate";
import { CONFIG_PATH, isAriPath, isTaskId, RECORD_EXTENSION, RECORD_GLOB } from "./store";

export const DESIGNS_PREFIX = ".ari/designs/";
export const ALLOWED_SIGNERS_PATH = ".ari/allowed_signers";
export const ARI_CONFIG_GLOBS: readonly string[] = [CONFIG_PATH, ".ari/packs/*.yaml", ALLOWED_SIGNERS_PATH];

const TASKS_PREFIX = ".ari/tasks/";
const KNOWLEDGE_PREFIX = ".ari/knowledge/";
const STATE_DOCUMENT_DIRECTORIES: readonly string[] = [TASKS_PREFIX, DESIGNS_PREFIX, KNOWLEDGE_PREFIX];
const DOCUMENT_EXTENSION = ".md";

export function isAriStatePath(path: string, artifacts: readonly string[]): boolean {
  if (path.startsWith(DESIGNS_PREFIX) && artifacts.includes(path)) return true;
  if (matchesAny(path, [RECORD_GLOB])) return isTaskId(basename(path, RECORD_EXTENSION));
  return STATE_DOCUMENT_DIRECTORIES.some((directory) => isStateDocument(path, directory));
}

export function isAriConfigPath(path: string): boolean {
  return matchesAny(path, ARI_CONFIG_GLOBS);
}

export function scopedPaths(paths: readonly string[], artifacts: readonly string[]): string[] {
  return paths.filter((path) => !isAriStatePath(path, artifacts) && !isAriConfigPath(path));
}

export function holdsAriState(directory: string, artifacts: readonly string[]): boolean {
  const prefix = `${directory}/`;
  return [...STATE_DOCUMENT_DIRECTORIES, ...artifacts].some((path) => path.startsWith(prefix));
}

export function strayAriPaths(paths: readonly string[], artifacts: readonly string[]): string[] {
  return scopedPaths(paths, artifacts).filter(isAriPath);
}

export function designArtifacts(pack: Pack | null, id: string): string[] {
  if (pack === null) return [];
  const paths = pack.stages.flatMap((stage) =>
    stage.gates.flatMap((gate) => (gate.kind === "artifact" ? [artifactFile(gate.path, id)] : [])),
  );
  return [...new Set(paths)].filter((path) => path.startsWith(DESIGNS_PREFIX));
}

function isStateDocument(path: string, directory: string): boolean {
  if (!path.startsWith(directory) || !path.endsWith(DOCUMENT_EXTENSION)) return false;
  const id = path.slice(directory.length, path.length - DOCUMENT_EXTENSION.length);
  return isTaskId(id) && !INSTRUCTION_IDS.has(id);
}
