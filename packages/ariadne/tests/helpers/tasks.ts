import { contractFile } from "../../src/services/store";
import { createTask, readyTask } from "../../src/services/workflow";
import type { TestRepo } from "./git-repo";

export type CheckFields = { run: string; expect?: "pass" | "fail" | "regression"; timeout?: number };

export type ContractFields = {
  title: string;
  pack?: string;
  scope: string[];
  lock?: string[];
  depends?: string[];
  criteria?: { id: string; text: string; checks: string[] }[];
  checks?: Record<string, CheckFields>;
  invariants?: string[];
  budget?: { attempts: number };
};

export const AT = "2026-11-29T10:00:00.000Z";
export const clock = (): string => AT;

export function contractText(fields: ContractFields): string {
  const lines = Object.entries(fields)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${key}: ${JSON.stringify(value)}`);
  return `---\n${lines.join("\n")}\n---\nA task used by the Ariadne service tests.\n`;
}

export function regressionProbe(title: string, run: string): ContractFields {
  return {
    checks: { probe: { expect: "regression", run } },
    criteria: [{ checks: ["probe"], id: "AC-1", text: "The bug stays fixed" }],
    pack: "bugfix",
    scope: ["src/**"],
    title,
  };
}

export async function readyContract(repo: TestRepo, fields: ContractFields): Promise<string> {
  const { id } = await createTask(repo.root, fields.title, { clock });
  repo.write(contractFile(id), contractText(fields));
  await readyTask(repo.root, id, { clock });
  return id;
}
