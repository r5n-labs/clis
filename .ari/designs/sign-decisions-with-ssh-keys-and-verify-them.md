# Sign decisions with SSH keys and verify them in CI

## Problem
<!--
What is wrong or missing, for whom, and what happens today.
-->
A person's decisions live in the task record (`.ari/tasks/<id>.json`), which any process that can write files can edit:

- a stage approval is an entry in `approvals` plus an `approved` history event;
- an answer is a `resolved` event plus a promoted note;
- an accepted contract change is an `amended` event and new frozen hashes.

I reproduced both attacks:
- **A forged approval.** An agent called `reviewedState` to compute the current tree hash and pushed `{ treeHash, artifactHashes, stage, at, by }` into `approvals`. `ari done` advanced the stage.
- **A forged command.** After the verify tasks, CI can prove that an approval entry exists, but not that a person made it.

The terminal check of the previous task slows an agent down, but it does not stop an agent that fakes a terminal. A signature alone is not enough either: unless it binds the decision's place in the history, an agent can re-attach a genuine signature to an approval that a contract change withdrew, or to a repeated answer.

## Context
<!--
What already exists that this design has to respect.
List the committed knowledge entries you consulted by id, one per line: - <id>: why it matters (find them with ari memory --search <words>). Never cite a local: entry or copy its text; designs are committed.
-->
**The owner's decisions:**
- Decisions are signed with SSH keys, as git signs commits.
- `ari verify` checks them against an allowed signers file read from the base ref.
- Signing covers stage approvals, answers and accepted contracts, but not `--config`.
- It is turned on with `decisions.signing: "required" | "off"`, default off with a doctor warning; unsigned or invalid decisions fail `ari done` locally and `ari verify` in CI. The doctor and install parts are the next task.

**OpenSSH (10.x here):**
- `ssh-keygen -Y sign -n <namespace> -f <key> <file>` writes `<file>.sig`. `-f` may name a private key, or a public key whose private half is in ssh-agent.
- `ssh-keygen -Y verify -f <allowed_signers> -I <principal> -n <namespace> -s <sig> [-Overify-time=<YYYYMMDDHHMMSS>Z]` reads the message on stdin and exits 0 when it verifies. Without the `Z` suffix the time is read in the local time zone.
- The allowed signers format is `<principals> [namespaces="..."] [valid-after=..] [valid-before=..] <keytype> <base64>`. Validity windows and `verify-time` need OpenSSH 8.8 or later, as git's documentation states.
- Git signs the same way:
  - `gpg.format=ssh`;
  - `user.signingkey` is a key path, or a `key::<public key>` literal;
  - `gpg.ssh.program` optionally replaces `ssh-keygen` for signing, for example a password manager's signer. `git config --show-scope` tells where a value comes from.

**The record and the decisions in ari:**
- `services/record-schema.ts` holds closed key lists (`RECORD_KEYS`, approval keys `artifactHashes, at, by, stage, treeHash`), and `domain/config.ts` holds `ROOT_KEYS`. An older ari rejects any new key, so ari 0.10 will reject both the new config key and the new record key.
- `services/workflow.ts`: `approveStage` (reviewedState, then `approve`), `resolveTask` and `amendTask` take the time from a clock and write under the task's lock.
- `amend` withdraws the approvals of the current stage but leaves their `approved` events in the history, and `resolve` appends a `resolved` event after the latest `blocked` one. A budget exhaustion always blocks with the same question, `attempt budget exhausted`.
- The previous task makes `ari approve` ask on a terminal before calling them.
- `services/absolute-path.ts` `absolutePathEnvironment` restricts program lookup to absolute PATH entries.

**The earlier verify tasks:**
- The history task gives each selected task the record at the fork and the record versions of the range, so the decisions that the fork's record did not hold are known whatever the commits look like. Its unpushed range of local mode has its own fork commit.
- The recompute task lists people gates in `attested` with `the approval is not signed`, and decides which review gates were a person's from the reference configuration.
- The paths task classifies `.ari/allowed_signers` as a configuration path, exempt from scopes and listed in `configChanges` as `{ path, details }`, and defines `VerifyRefConfigInvalid`.

**Knowledge entries consulted:**
- ari-covers-the-run-loop-task: authority stays in git and CI. Signatures and the allowed signers file are files in git, and verification needs only `ssh-keygen`, with no service.
- the-design-gate-checks-structure-only: a design approval is what carries weight, so it is the first decision to sign.
- commits-and-pull-requests-carry-no: the signer is the person; ari adds no attribution of its own.
- no-source-or-test-file-may: signing lives in its own `services/decisions/` modules, and the replay tests get a file of their own.

## Options
<!--
Two or more ways to solve the problem, each with what it costs.
-->
1. **SSH signatures through `ssh-keygen -Y`**, with an allowed signers file in the repository that CI reads from `<ref>`.
   - **Cost:** people must set up git SSH signing, and the record and configuration gain keys that ari 0.10 rejects.
   - **In favour:** no new dependency, the same trust model as signed commits, and hardware keys (`sk-`) give real presence.
2. **Require signed commits for record changes instead.**
   - **Cost:** the run queue and workers commit on the person's behalf, a squash merge drops the signatures, and a commit signature does not say which decision it covers.
3. **GPG or sigstore.**
   - **Cost:** another tool or an online service, which moves authority out of git.

## Decision
<!--
The option you chose, and why it beats the others.
-->
Option 1.

### Configuration and record
**Configuration:**
- `decisions: { signing: "off" | "required" }` is optional. It is absent from the parsed configuration unless set, and absent means off.
- `ROOT_KEYS` gains `decisions`.
- It stays out of the gates hash and the trust subject.

**The record.** `signatures` is optional, sorted by `at` and absent unless non-empty. Each entry is `SignatureEntry = { kind: "stage" | "answer" | "contract"; at: string; signer: string; payload: string; signature: string }`:
- `payload` is the exact text that was signed;
- `signature` is the armored `-----BEGIN SSH SIGNATURE-----` block;
- `RECORD_KEYS` gains `signatures`.

### The payload
`services/decisions/payload.ts` defines `decisionPayload(...)`, which returns `stableStringify` of:
- `v: 1`;
- `kind`;
- `task`: the id;
- `created`: `history[0].at`;
- `index`: the position that the decision's own event (`approved`, `resolved` or `amended`) takes in `history`;
- `at`: the time of the event;
- `signer`: `user.email`;
- `by`: the approver's `user.name`, or null;
- `base`, `contractHash` and `gatesHash` of the record after the decision;
- for a stage: `stage`, `treeHash` and `artifactHashes`;
- for an answer: `blockedAt`, the time of the latest `blocked` event, `questionSha256`, the sha256 of its detail, and `answerSha256`;
- for a contract: `reasonSha256`, `locksDigest` and `testsDigest` (`frozenDigest`), and `previousBase`.

**What a signature backs.** An entry backs exactly one decision: the event at `history[payload.index]`, whose type, `at`, `by` and stage match the payload; `entry.kind`, `entry.at` and `entry.signer` must equal the payload's. No entry backs two decisions. `matchProblems(entry, event, record)` returns the fields that differ:
- **stage and answer:** the event's own fields, `index`, and for an answer the `blocked` event just before it (`blockedAt` and the question digest). `base`, `contractHash` and `gatesHash` are matched only by the local gate, against the current record; in CI they stay for audit, because a later accepted change in the same commit legitimately moves them.
- **contract:** the `amended` event's detail, parsed by the history task's `amendedValues` (the reason, the contract, gates, locks and tests hashes and the base move).

### Git and signing
**Reading git** (`services/decisions/git-signing.ts`):
- `signingSetup(root)` reads `gpg.format`, `user.signingkey`, `user.email` and `gpg.ssh.program`, with `git config --show-scope`.
- It returns `{ program, programScope, keyFile, principal, publicKey, fingerprint }`, or a reason:
  - `gpg.format is not ssh`;
  - `user.signingkey is not set`;
  - `user.email is not set`;
  - `the key file <path> does not exist`;
  - `gpg.ssh.program is set in this repository's own git config (<scope>); set it in your global git config`: a program that a process in the repository can plant must not see the person's key or touch.
- A `key::` literal is written to a file in a private temporary directory (mode 0700, file mode 0600) and passed as `-f`, as git does.
- The public key comes from the literal, from a `.pub` path, or from `<path>.pub` next to a private key. The fingerprint is `SHA256:` and the unpadded base64 of the sha256 of the key blob, computed in-process.

**Signing** (`services/decisions/sign.ts`). `signDecision(setup, payload)`:
1. Writes the payload to `<tmp>/decision`.
2. Runs `<program> -Y sign -n ari-decision -f <keyFile> <tmp>/decision` with `absolutePathEnvironment`. Stdin and stderr are inherited, so a passphrase or a touch prompt reaches the person; stdout is captured, so `--json` keeps only its document on stdout.
3. Reads `<tmp>/decision.sig`.

`program` is `gpg.ssh.program` when set in the global or system configuration, and `ssh-keygen` otherwise.

**Checking** (`services/decisions/verify-signature.ts`). `verifySignature({ allowedSigners, entry, at })`:
1. Writes the allowed signers text and the signature to private temporary files.
2. Runs `ssh-keygen -Y verify -f <signers> -I <signer> -n ari-decision -s <sig>` with the payload on stdin, adding `-Overify-time=<YYYYMMDDHHMMSS>Z` only when `at` is given. It always uses `ssh-keygen` through absolute PATH entries, never `gpg.ssh.program`.
3. Returns `{ ok, reason }`. The reason is the first line of stderr.

A missing `ssh-keygen` throws `Exit` with tag `DecisionVerifierUnavailable`: `ssh-keygen is not on an absolute PATH entry, so ari cannot check signed decisions`, hint `Install OpenSSH 8.8 or later`. An `ssh-keygen` that rejects an option fails the decision with its stderr; neither case is ever a skip.

`services/decisions/allowed-signers.ts` holds `ALLOWED_SIGNERS_PATH = ".ari/allowed_signers"`, `readAllowedSigners(root | commit)` and `signerChanges(before, after)` for the configuration report.

### Recording a decision
`approveStage`, `resolveTask` and `amendTask` take an optional `sign: (payload: string) => Promise<SignatureEntry>`:
1. They compute the new record outside the lock: state, time, index and frozen hashes.
2. They build the payload and await `sign`.
3. They write the decision and its entry under the task's lock, after checking that the record did not change while the person signed; otherwise: `task "<id>" changed while the decision was signed; run the command again`.

**The policy for recording and for `ari done`** is required when `decisions.signing` is `required` in the working tree or in the configuration at the task's base commit (`fileAt(record.base)`), whichever is stricter. The allowed signers are the base commit's when the base requires signing, and the working tree's otherwise. When the base commit is missing, the working tree decides.

When the policy is required, `commands/approve.ts` passes `sign`. Before the terminal confirmation it fails with `DecisionSigningUnavailable` and the setup reason when git is not set up; the confirmation summary adds `signing with <program> and <fingerprint> as <principal>`. The `sign` function:
- signs, and wraps a failure as `DecisionSigningFailed` (`<program> could not sign the decision: <stderr>`);
- verifies the new signature at once with `ssh-keygen` against the allowed signers, and fails with `DecisionSignerNotAllowed` (`your signing key is not listed for <email> in .ari/allowed_signers`) before anything is written.

### The local gate and ari done
When the policy is required:
- `approvalGate` (`services/gates.ts`) counts only an approval whose signatures entry verifies against the allowed signers, backs this approval and no other decision, and whose payload names this approval's event index, lies after the task's last `amended` event and matches the record's current `base`, `contractHash` and `gatesHash`. When none does, the summary is `stage <stage> has no approval with a valid signature; a person runs 'ari approve <id>' with a key that .ari/allowed_signers lists`. The people fallback of `reviewGate` is the same gate.
- `completeStage` fails with a named problem, `the <kind> decision at <at> carries no valid signature, but decisions.signing is required`, for every `resolved` or `amended` event since the start whose signature does not verify or match. A task cannot unblock itself or re-freeze its own contract.

An approval that a contract change withdrew and that an agent appends again names an index before the `amended` event, so it does not count. An answer appended again after a second block names the wrong index and `blockedAt`. The local gate is early feedback: the policy and the signers in the working tree are files the agent can edit, and CI, which reads them from `<ref>`, is the boundary.

### Verification in CI
`services/verify/signatures.ts` holds `decisionProblems(context, task)`.

**`--base <ref>`:**
- The policy is `decisions.signing` from `<ref>`'s configuration, and the signers are `<ref>`'s `.ari/allowed_signers`. A configuration at `<ref>` that does not parse fails with `VerifyRefConfigInvalid`.
- **The new decisions** are those of H that the record at the fork does not hold, compared by event index and fields: every `approved`, `resolved` and `amended` event after the fork record's history, and every approval missing from the fork record's `approvals`. When the task was not active, blocked or done at the fork, every decision of the incarnation is new. A record committed inside the range is never the baseline, so a forged approval committed with the start, or a whole task in one commit (a squash, the run queue's commit), is checked in full.
- Each new decision needs a signatures entry that backs only it, verifies at the current time (no `-Overify-time`, so a key whose `valid-before` has passed cannot sign by backdating), and whose payload matches the event as above.
- **Stages passed in the range.** For every stage whose `advanced` or `done` event is new and whose people gate passed (as the recompute task decides from the reference configuration), some signed approval of that stage must lie after the last `amended` event before that `advanced` or `done` event.
- **The problems:**
  - `the <kind> decision of "<id>" at <at> (stage <stage>) carries no signature, but decisions.signing is required at <ref>`;
  - `... carries a signature that does not verify against .ari/allowed_signers at <ref>: <reason>`;
  - `... does not match the signed payload: <fields>`;
  - `stage <stage> of "<id>" passed without a signed approval made after its last accepted change`.
- A missing allowed signers file at `<ref>` while signing is required makes every new decision fail with the reason `.ari/allowed_signers does not exist at <ref>`.

**`--all`:** every entry is verified against HEAD's allowed signers with `-Overify-time=<at>Z`. None is required. A signer for whom HEAD's file has no line at all is listed as attested (`signed by <signer>, whom .ari/allowed_signers at HEAD no longer lists`), so removing a departed person does not fail old tasks; any other failure is a problem.

**The unpushed range of local mode:** the `--base` rules, with the policy and the allowed signers of the range's fork commit, which matches what CI will do with that commit as `<ref>`.

**The attested reasons** become `approved by <by> at <at>; signed by <signer>` for a verified entry, and stay `approved by <by> at <at>; the approval is not signed` otherwise.

**Changes to the signers.** For `.ari/allowed_signers` in `configChanges`, `details` holds one line per signer line that the range added or removed: `added <principal> <key type> SHA256:<fingerprint>` or `removed ...`. The text output prints them under the path, so a pull request that adds a key shows whose key it is.

### Documentation and tests
**Documentation.** The reference has a "Signed decisions" section; `docs/design.md` gets Security and Verification; the README gets the people-only paragraph and CI; `SECURITY.md` covers:
- the payload, its index binding, the namespace and the file format;
- where the local gate and CI read the policy and the signers, and that the local gate is early feedback while CI is the boundary;
- the error tags;
- revocation: set `valid-before` on a line rather than deleting it, and rotate keys by adding a line;
- OpenSSH 8.8 or later;
- turning signing on between tasks, because a task's earlier decisions are unsigned;
- the upgrade rule: ari 0.10 rejects `decisions` and `signatures`, so upgrade every copy of ari, in CI, on people's machines and in run queues, before turning signing on;
- the presence warning: a key in an agent that does not confirm each use can be used by any process of the same user. Prefer an `sk-` key or `ssh-add -c`.

`packages/ariadne/AGENTS.md` names `services/decisions/` and its rule that verification never runs `gpg.ssh.program`.

**Tests.** The keys are made in the fixture with `ssh-keygen -t ed25519 -N "" -q -f <tmp>/key`, with repo-local `gpg.format ssh`, `user.signingkey <tmp>/key` and `user.email`. `SSH_AUTH_SOCK` is removed from the child environment, and there is no network. Approvals go through the terminal entry of the previous task.
- `tests/cli/decisions-sign.test.ts`:
  - the three modes sign;
  - unset `gpg.format`, a missing key, a repository-local `gpg.ssh.program` and an unlisted key each fail and record nothing;
  - signing off writes no `signatures` key;
  - `key::` literals.
- `tests/cli/decisions-gate.test.ts`: case E (a self-computed approval) stays waiting; a signed approval passes; an unsigned `resolved` event fails `ari done`; signing required only at the base commit still applies.
- `tests/cli/decisions-verify.test.ts`:
  - an unsigned approval, a forged signature (signed by an unlisted key) and a payload swapped between tasks fail `--base`;
  - an allowed signers file changed in the branch does not help, and its `configChanges` details name the added key;
  - decisions present at the fork pass;
  - `--all`, including a signer removed from HEAD's file (attested);
  - the unpushed range;
  - a missing `ssh-keygen` on the absolute PATH;
  - the attested reason.
- `tests/cli/decisions-replay.test.ts`:
  - an approval withdrawn by `--contract` and appended again;
  - an answer replayed after a second budget exhaustion;
  - a signed design approval followed by an accepted contract change in one commit (passes `--base` and `--all`);
  - a forged approval committed with the start, and a whole done task in one commit, with signing required at `<ref>`.
- `tests/services/decisions.test.ts`: the payload's canonical form, `matchProblems`, parsing the git setup and its scopes, fingerprints, and `signerChanges`.

## Acceptance criteria
<!--
One line per criterion of the contract, written as - AC-1: what must be true.
The ids must be exactly the ids of the contract's criteria.
-->
- AC-1: The configuration accepts an optional decisions.signing of 'off' or 'required' (any other value or key is a configuration error naming decisions.signing); it is absent from the parsed configuration unless set, outside the gates hash and outside the trust subject, so configurations and records written by ari 0.10 read and hash as before; the allowed signers live in .ari/allowed_signers in the OpenSSH allowed signers format; records gain an optional signatures list of { kind, at, signer, payload, signature } that is absent unless a signed decision was recorded
- AC-2: With decisions.signing required in the working tree or at the task's base commit, ari approve <id>, --answer and --contract build the canonical payload of the decision (version, kind, task, created, the index of the decision's event in the history, at, signer, by, base, contractHash, gatesHash, and the stage, treeHash and artifactHashes, or the time of the blocked event it answers and the question and answer digests, or the reason, locks and tests digests and the previous base), show the signing program and the key's SHA256 fingerprint in the terminal summary, sign it with '<gpg.ssh.program or ssh-keygen> -Y sign -n ari-decision -f <key>' using git's user.signingkey (a key file, a public key whose private half is in ssh-agent, or a key:: literal) with gpg.format ssh and user.email as the principal, check the signature at once with ssh-keygen against the allowed signers, and only then record the decision together with its signatures entry; a missing setup, or a gpg.ssh.program set in the repository's local or worktree git config, fails with DecisionSigningUnavailable, a failed signing with DecisionSigningFailed, an unlisted key with DecisionSignerNotAllowed, and each records nothing; with signing off nothing is signed and the record has no signatures key
- AC-3: When the configuration of the task's base commit or of the working tree requires signing, the approval gate and the people fallback of the review gate count only an approval whose signatures entry verifies with ssh-keygen -Y verify -n ari-decision -I <signer> against the allowed signers (the base commit's when it requires signing, otherwise the working tree's), backs no other decision, carries the kind, time and signer of its payload, and whose payload names this approval's event index, lies after the task's last amended event and matches the record's current base, contractHash and gatesHash; otherwise the stage stays waiting with the summary 'stage <stage> has no approval with a valid signature'; ari done also fails, naming the decision, when a resolved or amended event since the start lacks such a signature; so case E, an approval with a self-computed tree hash, leaves the stage waiting
- AC-4: ari verify --base <ref> reads decisions.signing and .ari/allowed_signers from <ref>; when signing is required there, every approval, resolved event and amended event of the record that the record at the fork does not hold (all of them when the task was not active, blocked or done at the fork) must carry a signatures entry that backs no other decision, verifies against <ref>'s allowed signers (never the branch's) at the current time, and whose payload matches the event's own fields and index (an amended event's detail for a contract decision, the answered blocked event for an answer), and every stage that passed in the range with a people gate must be backed by such an approval of its stage made after the last amended event before the stage finished; a missing, invalid or mismatched signature is a problem that names the decision, the stage or kind and the time; a missing ssh-keygen fails with Exit tag DecisionVerifierUnavailable and an unreadable configuration at <ref> with VerifyRefConfigInvalid, never a skip; ssh-keygen is looked up only through absolute PATH entries and never through gpg.ssh.program
- AC-5: ari verify --all checks every signature that a record holds against HEAD's allowed signers with -Overify-time set to the payload's time in UTC (a Z suffix) and requires none, listing a signer that HEAD's file no longer lists as attested rather than failed; the unpushed range of plain ari verify applies the rules of --base with the policy and the allowed signers of its fork commit; the attested reason of a people gate becomes 'approved by <by> at <at>; signed by <signer>' for a verified signature and stays 'approved by <by> at <at>; the approval is not signed' otherwise
- AC-6: A signed approval cannot be replayed: an approval that a contract change withdrew and that is appended again, and an answer whose resolved event is appended again after a second block with the same question, both fail ari done and ari verify --base; a signed design approval followed by an accepted contract change, committed together in one commit, passes --base and --all; a forged unsigned approval committed in the same commit as the start, and a whole done task committed in one commit with unsigned approvals, fail --base when <ref> requires signing
- AC-7: When the range changes .ari/allowed_signers, its configChanges entry lists in details one 'added <principal> <key type> SHA256:<fingerprint>' or 'removed <principal> <key type> SHA256:<fingerprint>' line per changed signer line, and the text output prints them under the path
- AC-8: docs/reference.md, docs/design.md, the README and SECURITY.md describe the payload, the namespace ari-decision, the allowed signers file, where CI and the local gate read the policy and the signers, the error tags, revocation through valid-before rather than deleting a line, OpenSSH 8.8 or later, turning signing on between tasks, that ari 0.10 rejects a configuration with decisions and a record with signatures so every copy of ari must be upgraded before signing is turned on, that the local gate is early feedback and CI is the boundary, and that a key which needs no user presence (anything but an sk- key or an agent that confirms each use) can be used by an agent running as the same user; packages/ariadne/AGENTS.md names services/decisions/; the command drift test passes

## Scope
<!--
The files and areas the change touches and what it leaves alone; keep it inside the contract's scope.
-->
**Touches:**
- a new `services/decisions/`: `payload.ts`, `git-signing.ts`, `sign.ts`, `verify-signature.ts` and `allowed-signers.ts`;
- `services/absolute-path.ts` and `services/repo.ts`: git config reads with scopes;
- `services/ari-paths.ts`: the path constant;
- `services/workflow.ts` (the `sign` option and the decision checks of `completeStage`), `services/gates.ts` (the approval gate) and `services/record-schema.ts`;
- `services/verify/`: a new `signatures.ts`, the attested reasons and the details of `configChanges`;
- `domain/config.ts`, `domain/record.ts` and `domain/types.ts`;
- `commands/approve.ts` and `commands/approve-confirm.ts`;
- `commands/memory/verify.ts`;
- the new tests and helpers;
- the reference, the design document, the README, `packages/ariadne/AGENTS.md` and `SECURITY.md`.

**Leaves alone:**
- `--config` trust;
- `ari doctor` and `ari install` (the next task);
- commit signing;
- key generation, which ari never does.

The approve, verify and run-queue suites of the earlier tasks are locked, and `tests/services/trust.test.ts` proves that the trust subject is unchanged.

## Risks and open questions
<!--
What could go wrong and what you could not settle; write None if nothing.
-->
- **Keys without presence:** a key held in an ssh-agent without confirmation, or an unencrypted key file, can be used by any process of the same user, an agent included. Signing then proves only that the decision came from that user account. The documentation and the doctor warning say so; only an `sk-` key or a confirming agent proves presence.
- **A planted signer program:** ari refuses a `gpg.ssh.program` from the repository's own git config, and shows the program and fingerprint before the person touches the key. A program planted in the global git config by a process running as the person could still ask for a second touch; the doctor task shows where the program comes from.
- **Upgrade order:** a repository that turns signing on while some machine still runs ari 0.10 breaks that machine's `ari` on every record that carries a signature. The upgrade note is the only mitigation, because ari 0.10's closed key lists cannot be changed after the fact.
- **The namespace:** `ari-decision` is a plain name. A namespace in a domain the project controls (for example `ari-decision@<project domain>`) would be more unique, but this design keeps it short and fixed. The owner may want to choose another before release, because it cannot change later without re-signing.
- **Freshness of approvals:** a signed approval binds the tree hash that the person approved, but CI cannot map that tree to commits after a rebase or a squash. That an approval was still fresh at `ari done` stays attested; CI checks only that it came after the last accepted change of its stage.
- **Who controls the allowed signers:** `<ref>`'s allowed signers file is only as trustworthy as the review of changes to it. The paths task recommends CODEOWNERS for it, and `configChanges` names every added key.
