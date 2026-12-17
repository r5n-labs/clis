---
title: "Sign decisions with SSH keys and verify them in CI"
pack: "autonomous"
scope:
  - packages/ariadne/src/services/decisions/**
  - packages/ariadne/src/services/absolute-path.ts
  - packages/ariadne/src/services/ari-paths.ts
  - packages/ariadne/src/services/repo.ts
  - packages/ariadne/src/services/workflow.ts
  - packages/ariadne/src/services/gates.ts
  - packages/ariadne/src/services/record-schema.ts
  - packages/ariadne/src/services/verify/**
  - packages/ariadne/src/services/verify.ts
  - packages/ariadne/src/domain/config.ts
  - packages/ariadne/src/domain/record.ts
  - packages/ariadne/src/domain/types.ts
  - packages/ariadne/src/commands/approve.ts
  - packages/ariadne/src/commands/approve-confirm.ts
  - packages/ariadne/src/commands/memory/verify.ts
  - packages/ariadne/tests/cli/decisions-*.test.ts
  - packages/ariadne/tests/services/decisions.test.ts
  - packages/ariadne/tests/domain/config.test.ts
  - packages/ariadne/tests/domain/record.test.ts
  - packages/ariadne/tests/helpers/**
  - packages/ariadne/docs/reference.md
  - packages/ariadne/docs/design.md
  - packages/ariadne/README.md
  - packages/ariadne/AGENTS.md
  - SECURITY.md
  - .ari/designs/sign-decisions-with-ssh-keys-and-verify-them.md
lock:
  - packages/ariadne/tests/cli/approve.test.ts
  - packages/ariadne/tests/cli/approve-terminal.test.ts
  - packages/ariadne/tests/snapshots/auto.test.ts
  - packages/ariadne/tests/cli/verify.test.ts
  - packages/ariadne/tests/memory/verify.test.ts
  - packages/ariadne/tests/cli/verify-forgery.test.ts
  - packages/ariadne/tests/cli/verify-deleted.test.ts
  - packages/ariadne/tests/cli/verify-unfinished.test.ts
  - packages/ariadne/tests/cli/verify-unpushed.test.ts
  - packages/ariadne/tests/cli/verify-shapes.test.ts
  - packages/ariadne/tests/cli/verify-people.test.ts
  - packages/ariadne/tests/cli/verify-recompute.test.ts
  - packages/ariadne/tests/cli/verify-regression.test.ts
  - packages/ariadne/tests/cli/verify-coverage.test.ts
  - packages/ariadne/tests/cli/run-integration.test.ts
  - packages/ariadne/tests/cli/workers-integration.test.ts
  - packages/ariadne/tests/services/trust.test.ts
depends:
  - make-verify-trust-git-history-over-the-task
  - recompute-every-gate-that-verify-can-and-list
  - check-paths-under-ari-and-every-commit-against
  - confirm-decisions-at-a-terminal-by-retyping-the
criteria:
  - id: "AC-1"
    text: "The configuration accepts an optional decisions.signing of 'off' or 'required' (any other value or key is a configuration error naming decisions.signing); it is absent from the parsed configuration unless set, outside the gates hash and outside the trust subject, so configurations and records written by ari 0.10 read and hash as before; the allowed signers live in .ari/allowed_signers in the OpenSSH allowed signers format; records gain an optional signatures list of { kind, at, signer, payload, signature } that is absent unless a signed decision was recorded"
    checks: [decisions-unit]
  - id: "AC-2"
    text: "With decisions.signing required in the working tree or at the task's base commit, ari approve <id>, --answer and --contract build the canonical payload of the decision (version, kind, task, created, the index of the decision's event in the history, at, signer, by, base, contractHash, gatesHash, and the stage, treeHash and artifactHashes, or the time of the blocked event it answers and the question and answer digests, or the reason, locks and tests digests and the previous base), show the signing program and the key's SHA256 fingerprint in the terminal summary, sign it with '<gpg.ssh.program or ssh-keygen> -Y sign -n ari-decision -f <key>' using git's user.signingkey (a key file, a public key whose private half is in ssh-agent, or a key:: literal) with gpg.format ssh and user.email as the principal, check the signature at once with ssh-keygen against the allowed signers, and only then record the decision together with its signatures entry; a missing setup, or a gpg.ssh.program set in the repository's local or worktree git config, fails with DecisionSigningUnavailable, a failed signing with DecisionSigningFailed, an unlisted key with DecisionSignerNotAllowed, and each records nothing; with signing off nothing is signed and the record has no signatures key"
    checks: [decisions-sign, approve-unchanged]
  - id: "AC-3"
    text: "When the configuration of the task's base commit or of the working tree requires signing, the approval gate and the people fallback of the review gate count only an approval whose signatures entry verifies with ssh-keygen -Y verify -n ari-decision -I <signer> against the allowed signers (the base commit's when it requires signing, otherwise the working tree's), backs no other decision, carries the kind, time and signer of its payload, and whose payload names this approval's event index, lies after the task's last amended event and matches the record's current base, contractHash and gatesHash; otherwise the stage stays waiting with the summary 'stage <stage> has no approval with a valid signature'; ari done also fails, naming the decision, when a resolved or amended event since the start lacks such a signature; so case E, an approval with a self-computed tree hash, leaves the stage waiting"
    checks: [decisions-gate]
  - id: "AC-4"
    text: "ari verify --base <ref> reads decisions.signing and .ari/allowed_signers from <ref>; when signing is required there, every approval, resolved event and amended event of the record that the record at the fork does not hold (all of them when the task was not active, blocked or done at the fork) must carry a signatures entry that backs no other decision, verifies against <ref>'s allowed signers (never the branch's) at the current time, and whose payload matches the event's own fields and index (an amended event's detail for a contract decision, the answered blocked event for an answer), and every stage that passed in the range with a people gate must be backed by such an approval of its stage made after the last amended event before the stage finished; a missing, invalid or mismatched signature is a problem that names the decision, the stage or kind and the time; a missing ssh-keygen fails with Exit tag DecisionVerifierUnavailable and an unreadable configuration at <ref> with VerifyRefConfigInvalid, never a skip; ssh-keygen is looked up only through absolute PATH entries and never through gpg.ssh.program"
    checks: [decisions-verify]
  - id: "AC-5"
    text: "ari verify --all checks every signature that a record holds against HEAD's allowed signers with -Overify-time set to the payload's time in UTC (a Z suffix) and requires none, listing a signer that HEAD's file no longer lists as attested rather than failed; the unpushed range of plain ari verify applies the rules of --base with the policy and the allowed signers of its fork commit; the attested reason of a people gate becomes 'approved by <by> at <at>; signed by <signer>' for a verified signature and stays 'approved by <by> at <at>; the approval is not signed' otherwise"
    checks: [decisions-verify, verify-unchanged]
  - id: "AC-6"
    text: "A signed approval cannot be replayed: an approval that a contract change withdrew and that is appended again, and an answer whose resolved event is appended again after a second block with the same question, both fail ari done and ari verify --base; a signed design approval followed by an accepted contract change, committed together in one commit, passes --base and --all; a forged unsigned approval committed in the same commit as the start, and a whole done task committed in one commit with unsigned approvals, fail --base when <ref> requires signing"
    checks: [decisions-replay, decisions-verify]
  - id: "AC-7"
    text: "When the range changes .ari/allowed_signers, its configChanges entry lists in details one 'added <principal> <key type> SHA256:<fingerprint>' or 'removed <principal> <key type> SHA256:<fingerprint>' line per changed signer line, and the text output prints them under the path"
    checks: [decisions-verify]
  - id: "AC-8"
    text: "docs/reference.md, docs/design.md, the README and SECURITY.md describe the payload, the namespace ari-decision, the allowed signers file, where CI and the local gate read the policy and the signers, the error tags, revocation through valid-before rather than deleting a line, OpenSSH 8.8 or later, turning signing on between tasks, that ari 0.10 rejects a configuration with decisions and a record with signatures so every copy of ari must be upgraded before signing is turned on, that the local gate is early feedback and CI is the boundary, and that a key which needs no user presence (anything but an sk- key or an agent that confirms each use) can be used by an agent running as the same user; packages/ariadne/AGENTS.md names services/decisions/; the command drift test passes"
    checks: [decisions-sign, drift]
checks:
  decisions-sign:
    run: bun test packages/ariadne/tests/cli/decisions-sign.test.ts --timeout 30000
    expect: pass
    timeout: 300
  decisions-gate:
    run: bun test packages/ariadne/tests/cli/decisions-gate.test.ts --timeout 30000
    expect: pass
    timeout: 300
  decisions-verify:
    run: bun test packages/ariadne/tests/cli/decisions-verify.test.ts --timeout 30000
    expect: pass
    timeout: 600
  decisions-replay:
    run: bun test packages/ariadne/tests/cli/decisions-replay.test.ts --timeout 30000
    expect: pass
    timeout: 600
  decisions-unit:
    run: bun test packages/ariadne/tests/services/decisions.test.ts packages/ariadne/tests/domain/config.test.ts packages/ariadne/tests/domain/record.test.ts packages/ariadne/tests/services/trust.test.ts --timeout 30000
    expect: pass
    timeout: 300
  approve-unchanged:
    run: bun test packages/ariadne/tests/cli/approve.test.ts packages/ariadne/tests/cli/approve-terminal.test.ts packages/ariadne/tests/snapshots/auto.test.ts packages/ariadne/tests/cli/design.test.ts packages/ariadne/tests/cli/done-waiting.test.ts packages/ariadne/tests/cli/frozen-gates.test.ts packages/ariadne/tests/cli/workflow.test.ts packages/ariadne/tests/services/workflow.test.ts --timeout 30000
    expect: pass
    timeout: 1200
  verify-unchanged:
    run: bun test packages/ariadne/tests/cli/verify.test.ts packages/ariadne/tests/memory/verify.test.ts packages/ariadne/tests/cli/verify-forgery.test.ts packages/ariadne/tests/cli/verify-deleted.test.ts packages/ariadne/tests/cli/verify-unfinished.test.ts packages/ariadne/tests/cli/verify-unpushed.test.ts packages/ariadne/tests/cli/verify-shapes.test.ts packages/ariadne/tests/cli/verify-people.test.ts packages/ariadne/tests/cli/verify-recompute.test.ts packages/ariadne/tests/cli/verify-regression.test.ts packages/ariadne/tests/cli/verify-coverage.test.ts packages/ariadne/tests/cli/run-integration.test.ts packages/ariadne/tests/cli/workers-integration.test.ts --timeout 30000
    expect: pass
    timeout: 1500
  drift:
    run: bun test packages/ariadne/tests/cli/command-drift.test.ts --timeout 30000
    expect: pass
    timeout: 300
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 5
---
After the verify tasks, the only part of a record that CI still takes on trust is the people's decisions: an agent can append an approval, an answer or an accepted contract change to the JSON record, and nothing tells it apart from a person's. This task lets a repository require that every decision is signed with the person's SSH key, as git signs commits, against an allowed signers file that CI reads from <ref>, so an agent without the key cannot produce a decision that verify accepts. Each signature binds the decision's place in the history, so a genuine signature cannot be reused for a later, withdrawn or repeated decision, and CI checks every decision that the fork's record did not already hold, however the branch was committed.

Verify with signing required: append an approval with a self-computed tree hash to an sdlc record and run ari done, which stays waiting, then commit it and run ari verify --base <ref>, which names the unsigned approval; approve the stage with a test key listed in .ari/allowed_signers and both pass; re-add an approval that a contract change withdrew, and both fail again.
