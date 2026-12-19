import { readFileSync } from "node:fs";
import { join } from "node:path";
import { designReport } from "../domain/design";
import type { Contract, Gate, GateResult } from "../domain/types";
import { gateResult, plural } from "./evidence";
import { targetAt } from "./paths";
import { committableFileMessages, type LocalTier } from "./privacy-guard";
import { contractFile } from "./store";

export type ArtifactGate = Extract<Gate, { kind: "artifact" }>;
export type ArtifactFile = { size: number; read: () => string };
export type ArtifactInput = {
  gate: ArtifactGate;
  contract: Contract;
  path: string;
  file: ArtifactFile | null;
  tier: LocalTier | null;
};

const TASK_ID_PLACEHOLDER = "{id}";

export function artifactFile(path: string, id: string): string {
  return path.replaceAll(TASK_ID_PLACEHOLDER, id);
}

export function isStructured(gate: ArtifactGate): boolean {
  return gate.sections !== undefined || gate.traceable === true;
}

export function workingArtifact(root: string, path: string): ArtifactFile | null {
  const file = join(root, path);
  const stats = targetAt(file);
  return stats?.isFile() ? { read: () => readFileSync(file, "utf8"), size: stats.size } : null;
}

export function textArtifact(text: string): ArtifactFile {
  return { read: () => text, size: Buffer.byteLength(text) };
}

export function artifactResult({ contract, file, gate, path, tier }: ArtifactInput): GateResult {
  if (file === null) {
    const sections =
      gate.sections === undefined ? [] : [`Write ${path} with the sections: ${gate.sections.join(", ")}`];
    return gateResult("artifact", false, `${path} does not exist`, sections);
  }
  const size = `${path} has ${file.size} bytes`;
  const short = file.size < gate.minBytes ? `${size}; it needs at least ${gate.minBytes}` : null;
  if (!isStructured(gate)) return gateResult("artifact", short === null, short ?? size);
  const text = file.read();
  const report = designReport({
    contractPath: contractFile(contract.id),
    criteria: contract.criteria.map((criterion) => criterion.id),
    path,
    requirements: { sections: gate.sections ?? [], traceable: gate.traceable === true },
    text,
  });
  const committable = tier === null ? [] : committableFileMessages(path, text, tier);
  const found = [...report.problems, ...committable];
  const problems = short === null ? found : [short, ...found];
  if (problems.length > 0) {
    return gateResult(
      "artifact",
      false,
      `${path} has ${problems.length} ${plural(problems.length, "problem", "problems")}`,
      problems,
    );
  }
  const filled = `${report.filled} required ${plural(report.filled, "section", "sections")} filled`;
  const traced =
    gate.traceable === true ? `, ${report.traced} ${plural(report.traced, "criterion", "criteria")} traced` : "";
  return gateResult("artifact", true, `${size}, ${filled}${traced}`);
}
