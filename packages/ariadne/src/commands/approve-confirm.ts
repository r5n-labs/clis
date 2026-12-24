import { Cancel, Exit, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { hashContract } from "../domain/contract";
import { stableStringify } from "../domain/json";
import { availablePacks, gatesHash, resolvePack } from "../domain/packs";
import { amend, approve, type FrozenHashes, resolve } from "../domain/record";
import type { AriConfig, Stage, TaskRecord } from "../domain/types";
import { escapeHidden } from "../domain/visible-text";
import type { DecisionSigner } from "../services/decisions/recording";
import { currentStage, reviewedState, scopedTestHashes } from "../services/gates";
import { onInterrupt } from "../services/interrupts";
import { fileHashes, mergeBase, resolveCommit } from "../services/repo";
import { listProjectPacks, readConfig, readTask, type StoredTask } from "../services/store";

export type PendingDecision =
  | { kind: "stage"; id: string; by: string }
  | { kind: "answer"; id: string; answer: string }
  | { kind: "contract"; id: string; reason: string; onto: string | undefined };

type DecisionTask = StoredTask & { config: AriConfig; stage: Stage | null };
type FrozenPart = "contract" | "gates" | "locks" | "tests" | "base" | "artifacts" | "tree";
type FrozenState = Partial<Record<FrozenPart, string | null>>;
type Confirmation = { question: string; kept: string; lines: readonly string[] };

const FURTHER_LINE = "\n    ";
const YES_KEYS: ReadonlySet<string> = new Set(["y", "Y"]);
const ANSWER_CHOICES = "[y/N] ";
const TYPE_AHEAD_MS = 100;
const PRINTABLE_KEY = /^\P{C}$/u;
const NOTHING_RECORDED = "nothing was recorded";
const TRUST_KEPT = "the trust record was kept";
const UNFROZEN: FrozenHashes = { contractHash: "", gatesHash: null, lockHashes: {}, stageTestHashes: {} };
const FROZEN_ORDER: readonly FrozenPart[] = ["contract", "gates", "locks", "tests", "base", "artifacts", "tree"];
const FROZEN_CHANGES: Record<FrozenPart, string> = {
  artifacts: "an artifact of its stage changed",
  base: "the commit its base would move to changed",
  contract: "its contract changed",
  gates: "its gates changed",
  locks: "a locked file changed",
  tests: "a test file in its scope changed",
  tree: "the working tree changed",
};

export function requireDecisionTerminal(form: string): void {
  if (process.stdin.isTTY === true && process.stdout.isTTY === true) return;
  throw new Exit(
    "'ari approve' records a person's decision and needs a terminal: stdin and stdout must both be terminals",
    `A person runs '${form}' in a terminal and answers y when asked`,
    FAILURE_EXIT_CODE,
    { tag: "ApproveNeedsTerminal" },
  );
}

export async function confirmTaskDecision(
  root: string,
  decision: PendingDecision,
  prepareSigner: () => Promise<DecisionSigner | null>,
): Promise<DecisionSigner | null> {
  const before = readDecisionTask(root, decision);
  requireAcceptable(decision, before);
  const signer = await prepareSigner();
  const frozen = await frozenState(root, decision, before);
  const lines = [...summary(decision, before), ...(signer === null ? [] : [signer.summary])];
  await confirmYes({ kept: NOTHING_RECORDED, lines, question: question(decision, before) });
  const after = readDecisionTask(root, decision);
  requireUnchanged(decision.id, basisChange(before.task.record, after.task.record));
  requireUnchanged(decision.id, frozenChange(frozen, await frozenState(root, decision, after)));
  return signer;
}

export async function confirmRevoke(root: string): Promise<void> {
  const lines = [`Forget the trust record of ${root}.`];
  await confirmYes({ kept: TRUST_KEPT, lines, question: `Forget the trust record of ${root}?` });
}

function readDecisionTask(root: string, decision: PendingDecision): DecisionTask {
  const config = readConfig(root);
  const stored = readTask(root, decision.id, config);
  const { contract, record } = stored.task;
  const approving = decision.kind === "stage" && record.status === "active";
  const stage = approving ? currentStage(stored.task, resolvePack(contract.pack, listProjectPacks(root))) : null;
  return { ...stored, config, stage };
}

function requireAcceptable(decision: PendingDecision, { stage, task }: DecisionTask): void {
  const at = new Date().toISOString();
  const { record } = task;
  switch (decision.kind) {
    case "stage":
      approve(record, { artifactHashes: {}, by: decision.by, stage: stage?.name ?? "", treeHash: "" }, at);
      return;
    case "answer":
      resolve(record, decision.answer, at);
      return;
    case "contract":
      amend(record, { ...UNFROZEN, base: null, reason: decision.reason, stage: null }, at);
      return;
  }
}

async function frozenState(root: string, decision: PendingDecision, read: DecisionTask): Promise<FrozenState> {
  const contract = hashContract(read.contractText);
  switch (decision.kind) {
    case "answer":
      return { contract };
    case "stage": {
      if (read.stage === null) return { contract };
      const reviewed = await reviewedState(root, read.stage, decision.id);
      return { artifacts: stableStringify(reviewed.artifactHashes), contract, tree: reviewed.treeHash };
    }
    case "contract":
      return { ...(await amendedState(root, decision.onto, read)), contract };
  }
}

async function amendedState(root: string, onto: string | undefined, read: DecisionTask): Promise<FrozenState> {
  const { config, task } = read;
  const { contract, record } = task;
  const started = record.status === "active" || record.status === "blocked";
  const pack = availablePacks(listProjectPacks(root)).find((candidate) => candidate.name === contract.pack);
  const moved = started && onto !== undefined;
  return {
    base: moved ? await mergeBase(root, "HEAD", await resolveCommit(root, onto)) : null,
    gates: pack === undefined ? null : gatesHash(pack, config),
    locks: stableStringify(await fileHashes(root, contract.lock)),
    tests: started ? stableStringify(await scopedTestHashes(root, config, contract)) : null,
  };
}

function summary(decision: PendingDecision, { stage, task }: DecisionTask): string[] {
  switch (decision.kind) {
    case "stage":
      return [`Approve stage ${stage?.name ?? ""} of "${decision.id}" as ${decision.by}.`];
    case "answer":
      return [`Answer the question of "${decision.id}": ${task.record.question ?? ""}`, `with: ${decision.answer}`];
    case "contract":
      return [
        `Accept the changed contract of "${decision.id}": ${decision.reason}`,
        ...(decision.onto === undefined ? [] : [`and move its base to the merge base of HEAD and ${decision.onto}`]),
      ];
  }
}

function question(decision: PendingDecision, { stage }: DecisionTask): string {
  switch (decision.kind) {
    case "stage":
      return `Approve stage ${stage?.name ?? ""} of "${decision.id}"?`;
    case "answer":
      return `Record this answer to "${decision.id}"?`;
    case "contract":
      return `Accept the changed contract of "${decision.id}"?`;
  }
}

async function confirmYes({ kept, lines, question: asked }: Confirmation): Promise<void> {
  const key = await askForKey(`${[...lines, asked].map(visibleLine).join("\n")} ${ANSWER_CHOICES}`);
  process.stderr.write(`${key !== null && PRINTABLE_KEY.test(key) ? key : ""}\n`);
  if (key !== null && YES_KEYS.has(key)) return;
  const message = `Not confirmed, so ${kept}`;
  process.stderr.write(`${message}\n`);
  throw new Cancel(message);
}

function visibleLine(line: string): string {
  return escapeHidden(line).replaceAll("\n", FURTHER_LINE);
}

async function askForKey(prompt: string): Promise<string | null> {
  const input = process.stdin;
  const raw = input.isTTY === true && typeof input.setRawMode === "function";
  const restore = (): void => {
    if (raw) input.setRawMode(false);
  };
  const settled = onInterrupt(restore);
  try {
    if (raw) {
      input.setRawMode(true);
      await discardTypeAhead(input);
    }
    const pressed = readKey(input);
    process.stderr.write(prompt);
    return await pressed;
  } finally {
    restore();
    input.pause();
    settled();
  }
}

async function discardTypeAhead(input: NodeJS.ReadStream): Promise<void> {
  const discard = (): void => undefined;
  input.on("data", discard);
  await Bun.sleep(TYPE_AHEAD_MS);
  input.off("data", discard);
}

async function readKey(input: NodeJS.ReadStream): Promise<string | null> {
  if (input.readableEnded) return null;
  return await new Promise((settle) => {
    const finish = (key: string | null): void => {
      input.off("data", pressed);
      input.off("end", ended);
      input.off("error", ended);
      settle(key);
    };
    const pressed = (chunk: Buffer | string): void => finish(String(chunk));
    const ended = (): void => finish(null);
    input.on("data", pressed);
    input.once("end", ended);
    input.once("error", ended);
    input.resume();
  });
}

function requireUnchanged(id: string, change: string | null): void {
  if (change === null) return;
  throw new Exit(
    `Task "${id}" changed while the confirmation waited (${change}), so ${NOTHING_RECORDED}`,
    `Look at the task with 'ari task ${id}', then run the command again`,
    FAILURE_EXIT_CODE,
    { tag: "ApproveTaskChanged" },
  );
}

function basisChange(before: TaskRecord, after: TaskRecord): string | null {
  if (before.status !== after.status) return `its status is now ${after.status}`;
  if (before.stage !== after.stage) return "it is now at another stage";
  if (before.question !== after.question || lastAsked(before) !== lastAsked(after)) {
    return "it was asked another question";
  }
  return null;
}

function lastAsked(record: TaskRecord): string | null {
  return record.history.findLast((event) => event.type === "blocked")?.at ?? null;
}

function frozenChange(before: FrozenState, after: FrozenState): string | null {
  const part = FROZEN_ORDER.find((name) => before[name] !== after[name]);
  return part === undefined ? null : FROZEN_CHANGES[part];
}
