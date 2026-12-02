import { hashContract } from "../../domain/contract";
import { stableStringify } from "../../domain/json";
import { resolvePack } from "../../domain/packs";
import type { AriConfig } from "../../domain/types";
import { buildContext } from "../context";
import { listProjectPacks, readTask } from "../store";
import { artifactPaths, readArtifact } from "./artifacts";
import type { SnapshotPlan } from "./types";

export type Captured = { plan: SnapshotPlan; warnings: string[] };

export async function capturePlan(root: string, id: string, config: AriConfig): Promise<Captured> {
  const { contractText, task } = readTask(root, id, config);
  const pack = resolvePack(task.contract.pack, listProjectPacks(root));
  const reads = artifactPaths(pack, id).map((path) => readArtifact(root, path));
  const context = await buildContext(root, { commandOutput: false, id, journal: false });
  const { record } = task;
  const plan: SnapshotPlan = {
    artifacts: reads.flatMap(({ artifact }) => (artifact === null ? [] : [artifact])),
    context: {
      budget: context.budget,
      estimatedTokens: context.estimatedTokens,
      knowledge: context.knowledge,
      sha256: context.sha256,
      text: context.text,
    },
    contract: { sha256: hashContract(contractText), text: contractText },
    notes: record.notes.map((note) => ({ ...note })),
    record: {
      pack: pack.name,
      stage: record.stage,
      stageName: pack.stages[record.stage]?.name ?? null,
      status: record.status,
    },
  };
  return { plan, warnings: reads.flatMap(({ warning }) => (warning === null ? [] : [warning])) };
}

export function planKey(plan: SnapshotPlan): string {
  return stableStringify({
    artifacts: plan.artifacts.map(({ file, path }) => [path, file.sha256]),
    context: plan.context.sha256,
    contract: plan.contract.sha256,
    notes: plan.notes,
    record: plan.record,
  });
}
