import { join } from "node:path";
import { Exit } from "@r5n/cli-core";
import { designTemplate } from "../domain/design";
import type { Pack } from "../domain/types";
import { type ArtifactGate, artifactFile } from "./gates";
import { throughLink } from "./paths";
import { writeExclusively } from "./store";

export type ScaffoldedDesign = { path: string; created: boolean };

const ALREADY_WRITTEN = new Error("the design already exists");

export function scaffoldDesigns(root: string, pack: Pack, id: string, title: string): ScaffoldedDesign[] {
  const written = new Set<string>();
  return sectionedArtifacts(pack).flatMap((gate) => {
    const path = artifactFile(gate.path, id);
    if (written.has(path)) return [];
    written.add(path);
    return [{ created: writeDesign(root, path, designTemplate(title, gate.sections ?? [])), path }];
  });
}

function sectionedArtifacts(pack: Pack): ArtifactGate[] {
  return pack.stages.flatMap((stage) =>
    stage.gates.flatMap((gate) => (gate.kind === "artifact" && gate.sections !== undefined ? [gate] : [])),
  );
}

function writeDesign(root: string, path: string, text: string): boolean {
  if (throughLink(root, path)) {
    throw new Exit(
      `Cannot write the design template to ${path}: a directory on its way is a symbolic link`,
      "Replace the link with a real directory, or write the design by hand",
    );
  }
  try {
    writeExclusively(join(root, path), text, () => ALREADY_WRITTEN);
    return true;
  } catch (error) {
    if (error === ALREADY_WRITTEN) return false;
    const reason = error instanceof Error ? error.message : String(error);
    throw new Exit(
      `The task was created, but the design template could not be written to ${path} (${reason})`,
      `Write ${path} by hand with the sections of the pack`,
    );
  }
}
