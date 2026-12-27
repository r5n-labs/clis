import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { TaskRecord } from "../../src/domain/types";
import { type AriResult, expectOk } from "./cli";
import type { TestRepo } from "./git-repo";
import { FEATURE_TITLE, featureContract, featureDesign, featureTask } from "./run";

export type Failure = { _tag: string; message: string; hint: string; exitCode: number; causes: unknown[] };
export type Prepared = { argv: string[]; id: string | null };

export const ACCEPT = ["approve", "--accept"] as const;
export const REASON = "Widen the scope to the docs";
export const COMMANDS = JSON.stringify({ agents: { builder: { command: ["true", "{prompt}"] } } });

export function accepting(...codes: readonly (string | null | undefined)[]): string {
  return `ari ${ACCEPT.join(" ")} ${codes.join(",")}`;
}

export function failure(result: AriResult): Failure {
  return (JSON.parse(result.stdout) as { error: Failure }).error;
}

export function taskRecord(repo: TestRepo, id: string): TaskRecord {
  return JSON.parse(repo.read(`.ari/tasks/${id}.json`)) as TaskRecord;
}

export function listed(directory: string): string[] {
  return existsSync(directory) ? readdirSync(directory, { recursive: true }).map(String).sort() : [];
}

export function trustFiles(repo: TestRepo): string[] {
  return listed(join(repo.parent, "home", ".ari", "trust")).filter((name) => name.endsWith(".json"));
}

export function stateOf(repo: TestRepo, id: string | null): Record<string, unknown> {
  return {
    knowledge: listed(join(repo.root, ".ari", "knowledge")),
    record: id === null ? null : repo.read(`.ari/tasks/${id}.json`),
    snapshots: listed(join(repo.root, ".git", "ari", "snapshots")),
    trust: trustFiles(repo),
  };
}

export function decisionScreen(heading: string, id: string, rows: string, ending: string): string {
  return `\n${heading}\n  ${FEATURE_TITLE}\n  ${id}\n\n${rows}\n\n  ${ending}`;
}

export async function designStage(repo: TestRepo): Promise<string> {
  const id = await featureTask(repo, featureContract(), { start: true });
  repo.write(`.ari/designs/${id}.md`, featureDesign());
  return id;
}

export async function blockedTask(repo: TestRepo, question = "Which format?"): Promise<string> {
  const id = await featureTask(repo, featureContract(), { start: true });
  await expectOk(repo, ["task", id, "--block", question]);
  return id;
}

export async function changedContract(repo: TestRepo, fields = featureContract()): Promise<string> {
  const id = await featureTask(repo, fields, { start: true });
  repo.write(`.ari/tasks/${id}.md`, repo.read(`.ari/tasks/${id}.md`).replace('"src/**"', '"src/**","docs/**"'));
  return id;
}

export async function trustedCommands(repo: TestRepo): Promise<void> {
  repo.write(".ari/config.json", COMMANDS);
  await expectOk(repo, ["approve", "--config", "--yes"]);
}

export function recordingModes(repo: TestRepo): [string, () => Promise<Prepared>][] {
  return [
    ["a stage approval", () => designStage(repo).then((id) => ({ argv: ["approve", id], id }))],
    ["an answer", () => blockedTask(repo).then((id) => ({ argv: ["approve", id, "--answer", "Plain"], id }))],
    [
      "an accepted contract",
      () => changedContract(repo).then((id) => ({ argv: ["approve", id, "--contract", "--reason", REASON], id })),
    ],
    ["a revoke", () => trustedCommands(repo).then(() => ({ argv: ["approve", "--config", "--revoke"], id: null }))],
  ];
}
