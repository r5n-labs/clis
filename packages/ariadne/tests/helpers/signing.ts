import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runProcess } from "@r5n/cli-core/testing";
import { availablePacks } from "../../src/domain/packs";
import type { Approval, DecisionKind, SignatureEntry, TaskRecord } from "../../src/domain/types";
import { reviewedState } from "../../src/services/gates";
import { type AriOptions, type AriResult, ari, expectOk, startedTask } from "./cli";
import type { TestRepo } from "./git-repo";
import { editConfig } from "./run";
import { DONE_FILE, rewriteRecord, sourceTask } from "./verify";
import { APPROVER, LONG_DESIGN, recordOf } from "./verify-forge";

export type TestKey = { name: string; path: string; publicKey: string; keyType: string; fingerprint: string };
export type SignedPayload = Record<string, unknown> & { index: number; kind: string; at: string; signer: string };

export const SIGNER = "ari@example.test";
export const NAMESPACE = "ari-decision";
export const SIGNERS_PATH = ".ari/allowed_signers";
export const DESIGN = "design";
export const REVIEW = "review";
export const FLOW_TIMEOUT_MS = 120_000;
export const NO_VALID_SIGNATURE = "has no approval with a valid signature";

const FINGERPRINT = /(SHA256:[A-Za-z0-9+/]+)/;
const SUCCESS = 0;

export async function makeKey(repo: TestRepo, name: string): Promise<TestKey> {
  const path = join(repo.parent, name);
  await run(repo, ["ssh-keygen", "-t", "ed25519", "-N", "", "-q", "-C", name, "-f", path]);
  const [keyType = "", key = ""] = readFileSync(`${path}.pub`, "utf8").trim().split(" ");
  const listed = await run(repo, ["ssh-keygen", "-l", "-E", "sha256", "-f", `${path}.pub`]);
  const fingerprint = FINGERPRINT.exec(listed)?.[1] ?? "";
  return { fingerprint, keyType, name, path, publicKey: `${keyType} ${key}` };
}

export async function signingKey(repo: TestRepo, key: TestKey, root = repo.root): Promise<void> {
  await repo.gitIn(root, "config", "gpg.format", "ssh");
  await repo.gitIn(root, "config", "user.signingkey", key.path);
}

export function signerLine(key: TestKey, principal = SIGNER, options = ""): string {
  return `${principal}${options.length === 0 ? "" : ` ${options}`} ${key.publicKey}`;
}

export function allowSigners(repo: TestRepo, lines: readonly string[]): void {
  repo.write(SIGNERS_PATH, `${lines.join("\n")}\n`);
}

export function requireSigning(repo: TestRepo, signing: "off" | "required" = "required"): void {
  editConfig(repo, (config) => {
    config.decisions = { signing };
  });
}

export async function signingRepo(repo: TestRepo): Promise<TestKey> {
  const key = await makeKey(repo, "person");
  await signingKey(repo, key);
  allowSigners(repo, [signerLine(key)]);
  requireSigning(repo);
  return key;
}

export function withoutAgent(repo: TestRepo, env: Record<string, string> = {}): Record<string, string> {
  return { SSH_AUTH_SOCK: join(repo.parent, "no-agent.sock"), ...env };
}

export function decide(repo: TestRepo, args: readonly string[], options: AriOptions = {}): Promise<AriResult> {
  return ari(repo, args, { ...options, env: withoutAgent(repo, options.env) });
}

export async function expectDecided(repo: TestRepo, args: readonly string[]): Promise<AriResult> {
  const result = await decide(repo, args);
  if (result.exitCode !== 0) throw new Error(`ari ${args.join(" ")} exited ${result.exitCode}: ${result.stderr}`);
  return result;
}

export function signaturesOf(record: TaskRecord): SignatureEntry[] {
  return record.signatures ?? [];
}

export function entryAt(record: TaskRecord, index: number): SignatureEntry {
  const entry = signaturesOf(record)[index];
  if (entry === undefined) throw new Error(`The record of ${record.id} has no signature ${index}`);
  return entry;
}

export function payloadOf(entry: SignatureEntry): SignedPayload {
  return JSON.parse(entry.payload) as SignedPayload;
}

export function designPath(id: string): string {
  return `.ari/designs/${id}.md`;
}

export function sdlcTask(repo: TestRepo): Promise<string> {
  return startedTask(repo, sourceTask({ pack: "sdlc" }));
}

export async function approveDesign(repo: TestRepo, id: string): Promise<void> {
  repo.write(designPath(id), LONG_DESIGN);
  await expectDecided(repo, ["approve", id]);
}

export async function finishSigned(repo: TestRepo, id: string, afterDesign?: () => Promise<void>): Promise<void> {
  await approveDesign(repo, id);
  await expectOk(repo, ["done"]);
  await afterDesign?.();
  repo.write(DONE_FILE, "done\n");
  await expectOk(repo, ["done"]);
  await expectDecided(repo, ["approve", id]);
  await expectOk(repo, ["done"]);
}

export async function forgeApproval(repo: TestRepo, id: string, stage = DESIGN): Promise<Approval> {
  const definition = availablePacks([])
    .find((pack) => pack.name === "sdlc")
    ?.stages.find((candidate) => candidate.name === stage);
  if (definition === undefined) throw new Error(`the sdlc pack has no stage ${stage}`);
  const approval: Approval = {
    ...(await reviewedState(repo.root, definition, id)),
    at: new Date().toISOString(),
    by: APPROVER,
    stage,
  };
  rewriteRecord(repo.root, id, (record) => {
    record.approvals.push(approval);
    record.history.push({ at: approval.at, by: approval.by, detail: null, stage, type: "approved" });
  });
  return approval;
}

export async function forgedEntry(
  repo: TestRepo,
  key: TestKey,
  record: TaskRecord,
  kind: DecisionKind,
): Promise<SignatureEntry> {
  const { decisionPayload } = await import("../../src/services/decisions/payload");
  const payload = decisionPayload(record, kind, SIGNER, record);
  const signature = await signWith(repo, key, payload);
  return { at: record.history.at(-1)?.at ?? "", kind, payload, signature, signer: SIGNER };
}

export async function forgeSignedApproval(repo: TestRepo, id: string, key: TestKey): Promise<SignatureEntry> {
  await forgeApproval(repo, id);
  const entry = await forgedEntry(repo, key, recordOf(repo, id), "stage");
  rewriteRecord(repo.root, id, (record) => {
    record.signatures = [...signaturesOf(record), entry];
  });
  return entry;
}

export async function signWith(repo: TestRepo, key: TestKey, payload: string): Promise<string> {
  const directory = mkdtempSync(join(tmpdir(), "ari-forge-"));
  try {
    const file = join(directory, "decision");
    writeFileSync(file, payload);
    await run(repo, ["ssh-keygen", "-Y", "sign", "-n", NAMESPACE, "-f", key.path, file]);
    return readFileSync(`${file}.sig`, "utf8");
  } finally {
    rmSync(directory, { force: true, recursive: true });
  }
}

export async function verifiesWith(repo: TestRepo, signers: string, entry: SignatureEntry): Promise<boolean> {
  const directory = mkdtempSync(join(tmpdir(), "ari-check-"));
  try {
    writeFileSync(join(directory, "signers"), signers);
    writeFileSync(join(directory, "sig"), entry.signature);
    const argv = ["ssh-keygen", "-Y", "verify", "-f", join(directory, "signers"), "-I", entry.signer, "-n", NAMESPACE];
    const result = await runProcess([...argv, "-s", join(directory, "sig")], {
      env: { ...repo.env, ...withoutAgent(repo) },
      stdin: entry.payload,
    });
    return result.exitCode === SUCCESS;
  } finally {
    rmSync(directory, { force: true, recursive: true });
  }
}

async function run(repo: TestRepo, argv: readonly string[]): Promise<string> {
  const env = { ...repo.env, ...withoutAgent(repo) };
  const result = await runProcess([...argv], { cwd: repo.parent, env, stdin: "" });
  if (result.exitCode !== SUCCESS) throw new Error(`${argv.join(" ")} failed: ${result.stderr}`);
  return result.stdout;
}
