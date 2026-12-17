import { readFileSync } from "node:fs";
import { join } from "node:path";
import { designReport } from "../domain/design";
import { normaliseText } from "../domain/knowledge";
import type { Contract, Gate, GateResult, KnowledgeEntry } from "../domain/types";
import { gateResult, plural } from "./evidence";
import { listLocalKnowledge, localDirectory } from "./local-knowledge";
import { targetAt } from "./paths";
import { contractFile } from "./store";

export type ArtifactGate = Extract<Gate, { kind: "artifact" }>;
export type ArtifactFile = { size: number; read: () => string };
export type ArtifactInput = {
  gate: ArtifactGate;
  contract: Contract;
  path: string;
  file: ArtifactFile | null;
  local: readonly KnowledgeEntry[];
};

const LOCAL_ECHO_MIN_CHARS = 24;
const TASK_ID_PLACEHOLDER = "{id}";
const REGEXP_SPECIALS = /[.*+?^${}()|[\]\\]/g;

export function artifactFile(path: string, id: string): string {
  return path.replaceAll(TASK_ID_PLACEHOLDER, id);
}

function isStructured(gate: ArtifactGate): boolean {
  return gate.sections !== undefined || gate.traceable === true;
}

export async function localEntriesOf(root: string): Promise<KnowledgeEntry[]> {
  return listLocalKnowledge(await localDirectory(root));
}

export function workingArtifact(root: string, path: string): ArtifactFile | null {
  const file = join(root, path);
  const stats = targetAt(file);
  return stats?.isFile() ? { read: () => readFileSync(file, "utf8"), size: stats.size } : null;
}

export function textArtifact(text: string): ArtifactFile {
  return { read: () => text, size: Buffer.byteLength(text) };
}

export function artifactResult({ contract, file, gate, local, path }: ArtifactInput): GateResult {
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
  const found = [...report.problems, ...localProblems(path, text, local)];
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

function localProblems(path: string, text: string, local: readonly KnowledgeEntry[]): string[] {
  const normalised = normaliseText(text);
  return local.flatMap((entry) => {
    const cited = new RegExp(`${escapeRegExp(entry.id)}(?![0-9a-f]|-\\d)`).test(text);
    if (cited)
      return [
        `${path} cites the local entry ${entry.id}; local entries stay in this clone, so cite committed entries only`,
      ];
    const echo = normaliseText(entry.text);
    const repeats = entry.status === "active" && echo.length >= LOCAL_ECHO_MIN_CHARS && normalised.includes(echo);
    return repeats ? [`${path} repeats the text of the local entry ${entry.id}; local entries stay in this clone`] : [];
  });
}

function escapeRegExp(text: string): string {
  return text.replace(REGEXP_SPECIALS, "\\$&");
}
