import { basename, extname } from "node:path";
import { matchesAny } from "../domain/glob";
import type { Pack } from "../domain/types";
import { artifactFile } from "./artifact-gate";
import { CONFIG_PATH, CONTRACT_GLOB, isAriPath, isTaskId, RECORD_GLOB } from "./store";

export const DESIGNS_PREFIX = ".ari/designs/";
export const ARI_TASK_GLOBS: readonly string[] = [RECORD_GLOB, CONTRACT_GLOB];
export const ARI_DOCUMENT_GLOBS: readonly string[] = [".ari/designs/**/*.md", ".ari/knowledge/*.md"];
export const ARI_STATE_GLOBS: readonly string[] = [...ARI_TASK_GLOBS, ...ARI_DOCUMENT_GLOBS];
export const ALLOWED_SIGNERS_PATH = ".ari/allowed_signers";
export const ARI_CONFIG_GLOBS: readonly string[] = [CONFIG_PATH, ".ari/packs/*.yaml", ALLOWED_SIGNERS_PATH];

export function isAriStatePath(path: string, artifacts: readonly string[]): boolean {
  if (path.startsWith(DESIGNS_PREFIX) && artifacts.includes(path)) return true;
  if (matchesAny(path, ARI_TASK_GLOBS)) return isTaskId(basename(path, extname(path)));
  return matchesAny(path, ARI_DOCUMENT_GLOBS);
}

export function isAriConfigPath(path: string): boolean {
  return matchesAny(path, ARI_CONFIG_GLOBS);
}

export function scopedPaths(paths: readonly string[], artifacts: readonly string[]): string[] {
  return paths.filter((path) => !isAriStatePath(path, artifacts) && !isAriConfigPath(path));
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
