import { describe, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { deepFreeze } from "../../src/domain/freeze";
import { sha256Hex } from "../../src/domain/hash";
import { stableStringify } from "../../src/domain/json";
import { amend, approve, block, markReady, newRecord, resolve, start } from "../../src/domain/record";
import type { SignatureEntry, TaskRecord } from "../../src/domain/types";
import { listsPrincipal, parseSignerLine, signerChanges } from "../../src/services/decisions/allowed-signers";
import { type Backing, judgedDecisions } from "../../src/services/decisions/backing";
import { signingSetup } from "../../src/services/decisions/git-signing";
import {
  decisionPayload,
  type InForce,
  inForceOf,
  matchProblems,
  priorInForce,
} from "../../src/services/decisions/payload";
import { keyFingerprint } from "../../src/services/decisions/public-key";
import { verifySignature } from "../../src/services/decisions/verify-signature";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { makeKey, SIGNER, signerLine, signingKey, signWith } from "../helpers/signing";

const AT = "2026-11-29T10:00:00.000Z";
const BLOCKED_AT = "2026-11-29T10:30:00.000Z";
const LATER = "2026-11-29T11:00:00.000Z";
const BASE = "a".repeat(40);
const MOVED = "b".repeat(40);
const CONTRACT_HASH = "c".repeat(64);
const NEW_CONTRACT = "d".repeat(64);
const GATES_HASH = "7".repeat(64);
const TREE = "4".repeat(40);
const ARTIFACT = "5".repeat(64);
const TESTS = { "src/a.test.ts": "2".repeat(64) };
const LOCKS = { "src/locked.ts": "1".repeat(64) };
const FROZEN = { contractHash: CONTRACT_HASH, gatesHash: GATES_HASH, lockHashes: LOCKS, stageTestHashes: TESTS };
const QUESTION = "Which store keeps the sessions?";
const ANSWER = "The database keeps them";
const REASON = "Widen the scope";
const ED25519_KEY = "AAAAC3NzaC1lZDI1NTE5AAAAIFb13ZwZLYW9Q7jmhRvWfiRtWuovEjwfpr36sETtE6KL";
const EXPIRED = 'valid-before="20200101"';

function active(): TaskRecord {
  return deepFreeze(start(markReady(newRecord("task", AT), AT), BASE, FROZEN, AT));
}

function approved(): TaskRecord {
  const approval = { artifactHashes: { ".ari/designs/task.md": ARTIFACT }, by: "Ice", stage: "design", treeHash: TREE };
  return approve(active(), approval, LATER);
}

function entryOf(record: TaskRecord, kind: SignatureEntry["kind"], prior = record): SignatureEntry {
  const at = record.history.at(-1)?.at ?? LATER;
  return { at, kind, payload: decisionPayload(record, kind, SIGNER, prior), signature: "", signer: SIGNER };
}

function amended(record: TaskRecord, contractHash: string, at: string): TaskRecord {
  return amend(record, { ...FROZEN, base: null, contractHash, reason: REASON, stage: null }, at);
}

function appendedStart(record: TaskRecord, at: string): TaskRecord {
  const started = { at, by: null, detail: BASE, stage: null, type: "started" as const };
  return { ...record, history: [...record.history, started] };
}

describe("the decision payload", () => {
  test("serialises a stage approval as one sorted, compact line", () => {
    const expected = [
      `{"artifactHashes":{".ari/designs/task.md":"${ARTIFACT}"}`,
      `"at":"${LATER}"`,
      `"base":"${BASE}"`,
      `"by":"Ice"`,
      `"contractHash":"${CONTRACT_HASH}"`,
      `"created":"${AT}"`,
      `"gatesHash":"${GATES_HASH}"`,
      `"index":3`,
      `"kind":"stage"`,
      `"signer":"${SIGNER}"`,
      `"stage":"design"`,
      `"task":"task"`,
      `"treeHash":"${TREE}"`,
      `"v":1}`,
    ].join(",");

    expect(decisionPayload(approved(), "stage", SIGNER, active())).toBe(`${expected}\n`);
  });

  test("binds an answer to the blocked event it answers", () => {
    const record = resolve(block(active(), QUESTION, BLOCKED_AT), ANSWER, LATER);

    expect(JSON.parse(decisionPayload(record, "answer", SIGNER, record))).toEqual({
      answerSha256: sha256Hex(ANSWER),
      at: LATER,
      base: BASE,
      blockedAt: BLOCKED_AT,
      by: null,
      contractHash: CONTRACT_HASH,
      created: AT,
      gatesHash: GATES_HASH,
      index: 4,
      kind: "answer",
      questionSha256: sha256Hex(QUESTION),
      signer: SIGNER,
      task: "task",
      v: 1,
    });
  });

  test("binds an accepted contract to its digests and the base, contract and gates it replaced", () => {
    const amendment = { ...FROZEN, base: MOVED, contractHash: NEW_CONTRACT, reason: REASON, stage: "design" };
    const record = amend(active(), amendment, LATER);

    expect(JSON.parse(decisionPayload(record, "contract", SIGNER, active()))).toEqual({
      at: LATER,
      base: MOVED,
      by: null,
      contractHash: NEW_CONTRACT,
      created: AT,
      gatesHash: GATES_HASH,
      index: 3,
      kind: "contract",
      locksDigest: sha256Hex(stableStringify(LOCKS)),
      previousBase: BASE,
      previousContractHash: CONTRACT_HASH,
      previousGatesHash: GATES_HASH,
      reasonSha256: sha256Hex(REASON),
      signer: SIGNER,
      task: "task",
      testsDigest: sha256Hex(stableStringify(TESTS)),
      v: 1,
    });
  });
});

describe("matchProblems", () => {
  test("finds no difference between a decision and its own payload", () => {
    const record = approved();
    const approval = record.approvals[0];

    expect(matchProblems(entryOf(record, "stage"), record, { approval, inForce: inForceOf(record) })).toEqual([]);
  });

  test("names the fields that differ from the record, the event and the approval", () => {
    const record = approved();
    const entry = entryOf(record, "stage");
    const approval = record.approvals[0];
    const moved = { ...record, contractHash: NEW_CONTRACT };

    expect(matchProblems({ ...entry, at: AT }, record)).toEqual(["at"]);
    expect(matchProblems(entry, record, { approval: approval && { ...approval, treeHash: BASE } })).toEqual([
      "treeHash",
    ]);
    expect(matchProblems(entry, moved, { inForce: inForceOf(moved) })).toEqual(["contractHash"]);
    expect(matchProblems(entry, moved, { inForce: { ...inForceOf(record), base: MOVED } })).toEqual(["base"]);
    expect(matchProblems(entry, moved, { inForce: null })).toEqual([]);
    expect(matchProblems(entry, { ...record, id: "other" })).toEqual(["task"]);
    expect(matchProblems({ ...entry, payload: "{}" }, record)).toEqual(["payload"]);
  });

  test("ties an entry to the index of one event, so a repeated answer has none", () => {
    const answered = resolve(block(active(), QUESTION, BLOCKED_AT), ANSWER, LATER);
    const entry = entryOf(answered, "answer");
    const again = resolve(block(answered, QUESTION, LATER), ANSWER, LATER);
    const shifted = { ...again, history: again.history.slice(1) };

    expect(matchProblems(entry, again)).toEqual([]);
    expect(matchProblems(entry, shifted)).toContain("index");
  });

  test("ties an accepted contract to the values that the accepted change before it froze", () => {
    const first = amended(active(), NEW_CONTRACT, BLOCKED_AT);
    const second = amended(first, CONTRACT_HASH, LATER);
    const signed = entryOf(second, "contract", first);
    const swapped = entryOf(second, "contract", { ...first, contractHash: GATES_HASH });

    expect(priorInForce(signed)).toEqual({ base: BASE, contractHash: NEW_CONTRACT, gatesHash: GATES_HASH });
    expect(priorInForce(entryOf(approved(), "stage"))).toBeNull();
    expect(matchProblems(signed, second)).toEqual([]);
    expect(matchProblems(swapped, second)).toEqual(["previousContractHash"]);
    expect(matchProblems(entryOf(first, "contract", active()), first)).toEqual([]);
  });

  test("compares an accepted contract with the base, contract and gates in force after it", () => {
    const accepted = amended(active(), NEW_CONTRACT, LATER);
    const entry = entryOf(accepted, "contract", active());
    const weakened = { ...accepted, contractHash: CONTRACT_HASH };

    expect(matchProblems(entry, accepted, { inForce: inForceOf(accepted) })).toEqual([]);
    expect(matchProblems(entry, weakened, { inForce: inForceOf(weakened) })).toEqual(["contractHash"]);
    expect(matchProblems(entry, weakened, { inForce: { ...inForceOf(accepted), gatesHash: null } })).toEqual([
      "gatesHash",
    ]);
    expect(matchProblems(entry, weakened, { inForce: null })).toEqual([]);
  });

  test("keeps tying an accepted contract to the one before it across a started event that an agent appended", () => {
    const first = appendedStart(amended(active(), NEW_CONTRACT, BLOCKED_AT), BLOCKED_AT);
    const second = amended(first, CONTRACT_HASH, LATER);
    const swapped = entryOf(second, "contract", { ...first, contractHash: GATES_HASH });

    expect(matchProblems(swapped, second)).toEqual(["previousContractHash"]);
  });
});

describe("judgedDecisions", () => {
  const verified = (entry: SignatureEntry): Backing => ({ entry, problem: null });

  test("hands each decision the values in force after it, and none to a change accepted before the start", async () => {
    const ready = markReady(newRecord("task", AT), AT);
    const early = amended(ready, NEW_CONTRACT, AT);
    const started = start(early, BASE, FROZEN, BLOCKED_AT);
    const approval = { artifactHashes: {}, by: "Ice", stage: "design", treeHash: TREE };
    const reviewed = approve(started, approval, BLOCKED_AT);
    const accepted = amended(reviewed, NEW_CONTRACT, LATER);
    const entries = new Map([
      [2, entryOf(early, "contract", ready)],
      [4, entryOf(reviewed, "stage")],
      [5, entryOf(accepted, "contract", reviewed)],
    ]);
    const seen: [number, InForce | null][] = [];

    const decisions = await judgedDecisions(accepted, ({ index }, inForce) => {
      seen.push([index, inForce]);
      const entry = entries.get(index);
      if (entry === undefined) throw new Error(`no entry for event ${index}`);
      return Promise.resolve(verified(entry));
    });

    expect(decisions.map(({ index, kind }) => [index, kind])).toEqual([
      [2, "contract"],
      [4, "stage"],
      [5, "contract"],
    ]);
    expect(seen.reverse()).toEqual([
      [2, null],
      [4, { base: BASE, contractHash: CONTRACT_HASH, gatesHash: GATES_HASH }],
      [5, { base: BASE, contractHash: NEW_CONTRACT, gatesHash: GATES_HASH }],
    ]);
  });

  test("keeps comparing past a started event that an agent appended after the start", async () => {
    const accepted = amended(active(), NEW_CONTRACT, LATER);
    const entry = entryOf(accepted, "contract", active());
    const weakened = { ...appendedStart(accepted, LATER), contractHash: CONTRACT_HASH };
    const seen: (InForce | null)[] = [];

    await judgedDecisions(weakened, (_decision, inForce) => {
      seen.push(inForce);
      return Promise.resolve(verified(entry));
    });

    expect(seen).toEqual([inForceOf(weakened)]);
    expect(matchProblems(entry, weakened, { inForce: seen[0] ?? null })).toEqual(["contractHash"]);
  });
});

describe("allowed signers", () => {
  const key = `ssh-ed25519 ${ED25519_KEY}`;

  test("reads principals, options and the key, quoted or not, and skips comments", () => {
    expect(parseSignerLine(`a@example.test,b@example.test namespaces="ari-decision" ${key} laptop`)).toEqual({
      key: ED25519_KEY,
      keyType: "ssh-ed25519",
      options: 'namespaces="ari-decision"',
      principals: "a@example.test,b@example.test",
    });
    expect(parseSignerLine(`"a b@example.test" ${key}`)?.principals).toBe("a b@example.test");
    expect(parseSignerLine("# a comment")).toBeNull();
    expect(parseSignerLine("   ")).toBeNull();
    expect(parseSignerLine("a@example.test not-a-key")).toBeNull();
  });

  test("matches principals with OpenSSH patterns and negations", () => {
    const text = ["# people", `*@example.test,!bot@example.test ${key}`, `ops?@corp.test ${key}`].join("\n");

    expect(listsPrincipal(text, "ice@example.test")).toBe(true);
    expect(listsPrincipal(text, "bot@example.test")).toBe(false);
    expect(listsPrincipal(text, "ops1@corp.test")).toBe(true);
    expect(listsPrincipal(text, "ops12@corp.test")).toBe(false);
    expect(listsPrincipal(text, "ice@other.test")).toBe(false);
  });

  test("lists the signer lines that a change adds and removes", () => {
    const fingerprint = keyFingerprint(key);
    const before = `# people\n${SIGNER} ${key}\n`;
    const after = `# people\nnew@example.test ${key}\nnot a signer line\n`;

    expect(signerChanges(before, before)).toEqual([]);
    expect(signerChanges(null, before)).toEqual([`added ${SIGNER} ssh-ed25519 ${fingerprint}`]);
    expect(signerChanges(before, after)).toEqual([
      `added new@example.test ssh-ed25519 ${fingerprint}`,
      "added an unreadable line: not a signer line",
      `removed ${SIGNER} ssh-ed25519 ${fingerprint}`,
    ]);
  });

  test("names the options of a line, so revoking a key differs from listing it again", () => {
    const fingerprint = keyFingerprint(key);
    const listed = `${SIGNER} namespaces="ari-decision" ${key}\n`;
    const revoked = `${SIGNER} namespaces="ari-decision",valid-before="20270101" ${key}\n`;

    expect(signerChanges(listed, revoked)).toEqual([
      `added ${SIGNER} ssh-ed25519 ${fingerprint} with namespaces="ari-decision",valid-before="20270101"`,
      `removed ${SIGNER} ssh-ed25519 ${fingerprint} with namespaces="ari-decision"`,
    ]);
  });
});

describe("git signing setup and verification", () => {
  const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

  test("reports what is missing before a key can sign", async () => {
    const key = await makeKey(repo, "person");

    expect(await signingSetup(repo.root)).toEqual({ reason: "gpg.format is not ssh", setup: null });
    await repo.git("config", "gpg.format", "ssh");
    expect((await signingSetup(repo.root)).reason).toBe("user.signingkey is not set");
    await repo.git("config", "user.signingkey", "keys/person");
    expect((await signingSetup(repo.root)).reason).toBe(
      `the key file ${join(repo.root, "keys", "person")} does not exist`,
    );
    await signingKey(repo, key);
    await repo.git("config", "--unset", "user.email");
    expect((await signingSetup(repo.root)).reason).toBe("user.email is not set");
  });

  test("refuses a gpg.ssh.program from the local or worktree git config", async () => {
    await signingKey(repo, await makeKey(repo, "person"));
    await repo.git("config", "gpg.ssh.program", "/usr/bin/ssh-keygen");
    const local = await signingSetup(repo.root);
    await repo.git("config", "--unset", "gpg.ssh.program");
    await repo.git("config", "extensions.worktreeConfig", "true");
    await repo.git("config", "--worktree", "gpg.ssh.program", "/usr/bin/ssh-keygen");
    const worktree = await signingSetup(repo.root);

    expect(local.reason).toBe(
      "gpg.ssh.program is set in the local git config; set it only in your global or system git config",
    );
    expect(worktree.reason).toContain("gpg.ssh.program is set in the worktree git config");
  });

  test("computes the fingerprint that ssh-keygen shows, from a key file or a key:: literal", async () => {
    const key = await makeKey(repo, "person");
    await signingKey(repo, key);
    const fromFile = await signingSetup(repo.root);
    await repo.git("config", "user.signingkey", `key::${key.publicKey}`);
    const fromLiteral = await signingSetup(repo.root);

    expect(keyFingerprint(key.publicKey)).toBe(key.fingerprint);
    expect(fromFile.setup).toMatchObject({
      fingerprint: key.fingerprint,
      keyFile: key.path,
      keyType: "ssh-ed25519",
      literal: false,
      principal: SIGNER,
    });
    expect(fromFile.setup?.program).toEndWith("ssh-keygen");
    expect(fromLiteral.setup).toMatchObject({ fingerprint: key.fingerprint, literal: true });
    rmSync(`${key.path}.pub`);
    await signingKey(repo, key);
    expect((await signingSetup(repo.root)).reason).toBe(
      `the public key ${key.path}.pub does not exist; ari shows its fingerprint before it signs`,
    );
  });

  test("verifies a signature against the allowed signers, at the decision's time when asked", async () => {
    const key = await makeKey(repo, "person");
    const payload = decisionPayload(approved(), "stage", SIGNER, active());
    const signature = await signWith(repo, key, payload);
    const entry = { at: LATER, kind: "stage" as const, payload, signature, signer: SIGNER };
    const listed = `${signerLine(key)}\n`;
    const expired = `${signerLine(key, SIGNER, EXPIRED)}\n`;
    const where = "HEAD";
    const verifies = async (
      allowedSigners: string,
      changed: Partial<SignatureEntry>,
      at?: string,
    ): Promise<boolean> => {
      const query = { allowedSigners, entry: { ...entry, ...changed }, where };
      return (await verifySignature(at === undefined ? query : { ...query, at })).ok;
    };

    expect(await verifySignature({ allowedSigners: listed, entry, where })).toEqual({ ok: true, reason: "" });
    expect(await verifies(expired, {})).toBe(false);
    expect(await verifies(expired, {}, "2019-12-31T12:00:00.000Z")).toBe(true);
    expect(await verifies(listed, { signer: "x@example.test" })).toBe(false);
    expect(await verifies(listed, { payload: "{}\n" })).toBe(false);
    expect(await verifySignature({ allowedSigners: null, entry, where })).toEqual({
      ok: false,
      reason: ".ari/allowed_signers does not exist at HEAD",
    });
  });
});
