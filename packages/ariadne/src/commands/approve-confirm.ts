import { Exit, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { sha256Hex } from "../domain/hash";
import { stableLine } from "../domain/json";
import type { TaskRecord } from "../domain/types";
import {
  type Choice,
  followsContract,
  inRecordingOrder,
  requireContracts,
  rootOf,
  type TaskChoice,
  type TrustChoice,
} from "../services/approvals/choices";
import { displayedSigner, lastAsked } from "../services/approvals/displayed";
import { presenceSigner } from "../services/approvals/presence-signer";
import { settleProposal } from "../services/approvals/proposals";
import { type RecordedTask, recordDecision, rehearseDecision } from "../services/approvals/record";
import { requireSameBasis, requireSameState } from "../services/approvals/state";
import { type DecisionSigner, decisionSigner } from "../services/decisions/recording";
import { agentsMayStart } from "../services/presence/agents";
import { confirmPresence } from "../services/presence/confirm";
import { requirePinnedKeys, resolvePresence } from "../services/presence/method";
import { pinnedSigner, securityKeySignatures } from "../services/presence/pinned-key";
import { oneTouchAtATime } from "../services/presence/turn";
import { NOTHING_RECORDED, type PresenceChoice } from "../services/presence/types";
import { readConfig } from "../services/store";
import { grantTrust, type TrustStatus, trustStatus } from "../services/trust/status";
import { dialogReason } from "./approve-reason";
import { type ScreenEnding, screenText } from "./approve-screen";
import { decisionScreen, revokeScreen } from "./approve-sections";

export type RecordedTrust = { kind: "config"; trust: TrustStatus };
export type Recorded = RecordedTask | RecordedTrust;
export type Outcome =
  { status: "recorded"; recorded: Recorded } | { status: "failed"; error: unknown } | { status: "not-reached" };
export type Decided = { choice: Choice; outcome: Outcome };

type Signed = { choice: TaskChoice; signer: DecisionSigner | null };
type Prepared = Signed | { choice: TrustChoice; signer: null };

const TRUST_KEPT = "the trust record was kept";
const THIS_ONE_KEPT = "this decision was not recorded";
const LIST_AGAIN = "Look at the list again; its codes changed with the commands";

export async function decideTogether(here: string, picked: readonly Choice[]): Promise<Decided[]> {
  const choices = inRecordingOrder(picked);
  requireContracts(choices);
  for (const choice of choices) await rehearse(choice, choices);
  const prepared: Prepared[] = [];
  for (const choice of choices) prepared.push(await withSigner(choice));
  const [first] = choices;
  if (first === undefined) return [];
  const presence = await resolvePresence(rootOf(first));
  await requirePinnedKeys(presence, signingRoots(prepared));
  return oneTouchAtATime(presence.method, async () => {
    await confirmAll(here, prepared, presence);
    return recordAll(prepared, presence);
  });
}

export async function decideOne(here: string, choice: TaskChoice): Promise<RecordedTask> {
  const [decided] = await decideTogether(here, [choice]);
  if (decided?.outcome.status !== "recorded" || decided.outcome.recorded.kind === "config") {
    throw new Error(`The decision about task "${choice.decision.id}" ended without a result`);
  }
  return decided.outcome.recorded;
}

export async function confirmRevoke(root: string): Promise<void> {
  const presence = await resolvePresence(root);
  const { method } = presence;
  const request = {
    digest: sha256Hex(stableLine({ revoke: root })),
    kept: TRUST_KEPT,
    reason: `forget ari's trust record of ${root}`,
    screen: screenText(revokeScreen(root), { challenge: true, decisions: 1, method, signatures: 0 }),
  };
  await oneTouchAtATime(method, () => confirmPresence(presence, request), TRUST_KEPT);
}

async function rehearse(choice: Choice, choices: readonly Choice[]): Promise<void> {
  if (choice.subject === "trust" || followsContract(choice, choices)) return;
  await rehearseDecision(choice.state.root, choice.decision);
}

async function withSigner(choice: Choice): Promise<Prepared> {
  if (choice.subject === "trust") return { choice, signer: null };
  return { choice, signer: await decisionSigner(choice.state.root, choice.decision.id) };
}

function signingRoots(prepared: readonly Prepared[]): string[] {
  return prepared.filter(({ signer }) => signer !== null).map(({ choice }) => rootOf(choice));
}

async function confirmAll(here: string, prepared: readonly Prepared[], presence: PresenceChoice): Promise<void> {
  const choices = prepared.map(({ choice }) => choice);
  const signing = signingRoots(prepared);
  const { method } = presence;
  const signatures = method === "key" ? signing.length : await securityKeySignatures(signing);
  const challenge = method !== "key" || signatures < prepared.length;
  const ending: ScreenEnding = { challenge, decisions: prepared.length, method, signatures };
  const screen = screenText(decisionScreen(here, prepared), ending);
  if (!challenge) {
    process.stderr.write(screen);
    return;
  }
  const digest = decisionsDigest(choices);
  const reason = dialogReason(choices, method === "touch-id" && agentsMayStart());
  await confirmPresence(presence, { digest, kept: NOTHING_RECORDED, reason, screen });
  for (const choice of choices) await requireAsShown(choice, recordOf(choice));
}

async function recordAll(prepared: readonly Prepared[], presence: PresenceChoice): Promise<Decided[]> {
  const left = new Map<string, TaskRecord>();
  const decided: Decided[] = [];
  let failed = false;
  for (const [index, { choice, signer }] of prepared.entries()) {
    if (failed) {
      decided.push({ choice, outcome: { status: "not-reached" } });
      continue;
    }
    try {
      const recorded = await recordOne(choice, signer, presence, left, index);
      decided.push({ choice, outcome: { recorded, status: "recorded" } });
    } catch (error) {
      if (index === 0) throw error;
      failed = true;
      decided.push({ choice, outcome: { error, status: "failed" } });
    }
  }
  return decided;
}

async function recordOne(
  choice: Choice,
  signer: DecisionSigner | null,
  presence: PresenceChoice,
  left: Map<string, TaskRecord>,
  index: number,
): Promise<Recorded> {
  const kept = index === 0 ? undefined : THIS_ONE_KEPT;
  if (choice.subject === "trust") {
    const { root } = choice.status;
    if (index > 0) requireSameCommands(choice, kept);
    return { kind: "config", trust: grantTrust(root, readConfig(root), choice.status) };
  }
  const { decision, state } = choice;
  const task = `${state.root}\n${decision.id}`;
  const record = left.get(task) ?? state.stored.task.record;
  if (index > 0) {
    requireSameBasis(state.stored.task.record, record, kept);
    await requireAsShown(choice, record, kept);
  }
  const recorded = await recordDecision(state.root, decision, guarded(choice, signer, record, presence, kept));
  left.set(task, recorded.record);
  if (recorded.kind === "stage" && recorded.warning !== null) process.stderr.write(`${recorded.warning}\n`);
  await settle(choice, recorded.record);
  return recorded;
}

function guarded(
  { decision, frozen, stage }: TaskChoice,
  signer: DecisionSigner | null,
  record: TaskRecord,
  presence: PresenceChoice,
  kept: string | undefined,
): DecisionSigner | null {
  if (signer === null) return null;
  const present =
    presence.method === "key"
      ? pinnedSigner(presenceSigner(signer, presence.requireVerified, kept), presence.pinned, kept)
      : signer;
  return displayedSigner(present, { decision, frozen, record, stage }, kept);
}

async function requireAsShown(choice: Choice, record: TaskRecord | null, kept?: string): Promise<void> {
  if (choice.subject === "trust") {
    requireSameCommands(choice, kept);
    return;
  }
  if (record === null) return;
  const { decision, frozen, state } = choice;
  await requireSameState(state.root, { decision, frozen, record }, kept);
}

function requireSameCommands({ status }: TrustChoice, kept: string = NOTHING_RECORDED): void {
  const { root, sha256 } = status;
  if (trustStatus(root, readConfig(root)).sha256 === sha256) return;
  throw new Exit(
    `The commands that ari would run in ${root} changed while the confirmation waited, so ${kept}`,
    LIST_AGAIN,
    FAILURE_EXIT_CODE,
    { tag: "TrustedCommandsChanged" },
  );
}

async function settle({ decision, state }: TaskChoice, record: TaskRecord): Promise<void> {
  if (decision.kind === "stage") return;
  const warning = await settleProposal(state.root, record, decision.kind);
  if (warning !== null) process.stderr.write(`${warning}\n`);
}

function recordOf(choice: Choice): TaskRecord | null {
  return choice.subject === "trust" ? null : choice.state.stored.task.record;
}

function decisionsDigest(choices: readonly Choice[]): string {
  return sha256Hex(stableLine({ decisions: choices.map(digested) }));
}

function digested(choice: Choice): object {
  if (choice.subject === "trust") return { commands: choice.status.sha256, root: choice.status.root };
  const { decision, frozen, state } = choice;
  const { record } = state.stored.task;
  const { question, stage, status } = record;
  return { asked: lastAsked(record), decision, frozen, question, root: state.root, stage, status };
}
