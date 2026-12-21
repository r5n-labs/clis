---
title: "Parse SSHSIG signatures and record the presence platform facts"
pack: "autonomous"
scope:
  - packages/ariadne/src/services/decisions/sshsig.ts
  - packages/ariadne/tests/services/sshsig.test.ts
  - packages/ariadne/tests/helpers/sk-signature.ts
  - packages/ariadne/docs/design.md
lock:
  - packages/ariadne/src/services/decisions/payload.ts
  - packages/ariadne/src/services/decisions/sign.ts
  - packages/ariadne/src/services/decisions/verify-signature.ts
depends: []
criteria:
  - id: "AC-1"
    text: "src/services/decisions/sshsig.ts exports sshsigEvidence(armoured), a pure parser of OpenSSH's PROTOCOL.sshsig blob (armour, magic SSHSIG, version 1, publickey, namespace, reserved, hash_algorithm, signature) and of the inner signature of PROTOCOL.u2f (sigtype, sigbytes and, for sk-ssh-ed25519@openssh.com and sk-ecdsa-sha2-nistp256@openssh.com, the flags byte and the uint32 counter); it returns keyType, namespace, hashAlgorithm and sk { userPresent (flags & 0x01), userVerified (flags & 0x04), counter } for sk signatures and sk null for any other key type; unit tests cover sk-ssh-ed25519 and sk-ecdsa-sha2-nistp256 signatures with flags 0x00, 0x01 and 0x05 and an ed25519 signature made by the real ssh-keygen"
    checks: [sshsig]
  - id: "AC-2"
    text: "Malformed input never throws: missing or wrong armour lines, characters outside base64, a wrong magic, a version other than 1, a signature type that does not match the public key's type, trailing bytes, and the blob cut at every byte offset each return an error value whose text names what is wrong, and the tests assert it for every truncation point of both sk key types"
    checks: [sshsig]
  - id: "AC-3"
    text: "tests/helpers/sk-signature.ts builds sk-ssh-ed25519 and sk-ecdsa-sha2-nistp256 keys and SSHSIG signatures with node:crypto in the PROTOCOL.u2f layout (sha256(application) || flags || counter || sha256(signed data)); an integration test runs the real ssh-keygen -Y verify against an allowed_signers line for each key and flags value and it accepts them, including flags 0x00, which pins why ari must read the user-presence flag itself; changing the flags byte after signing makes ssh-keygen -Y verify fail for both key types"
    checks: [sshsig]
  - id: "AC-4"
    text: "The parser starts no process and reads no file: a test reads sshsig.ts and asserts that it imports only node:buffer and type modules and names none of node:child_process, node:fs, Bun.spawn, Bun.file or runCommand, and a test builds src/cli.ts with Bun.build in memory and asserts that the bundle does not contain the marker string that tests/helpers/sk-signature.ts exports, so no test helper reaches a bundle"
    checks: [sshsig]
  - id: "AC-5"
    text: "docs/design.md gains a 'Platform facts for presence' subsection under Security that records, with the commands run and their results on this machine (macOS, arm64, Apple OpenSSH 10.5p1): /usr/bin/osascript -l JavaScript runs LocalAuthentication canEvaluatePolicy for biometrics with stdin from /dev/null and an environment of only HOME, PATH=/usr/bin:/bin and LANG, and evaluatePolicy with a reply block and a run-loop spin returns through the reply (proved without a dialog by interactionNotAllowed, which ends with LAErrorNotInteractive -1004); ssh-keygen -Y verify accepts sk signatures with the user-presence flag clear and refuses a changed flags byte; the facts that need a person and were not probed (a real Touch ID dialog from a terminal, from Claude Code's '!' prefix and from its Bash tool, USB sk signing without SSH_SK_PROVIDER, a Secure Enclave key through sc_auth and ssh-keychain.dylib, whether '!' passes PreToolUse hooks and has a terminal) are listed as open with the command a person runs to settle each; nothing under packages/ariadne/src other than sshsig.ts changes"
    checks: [docs]
checks:
  sshsig:
    run: bun test packages/ariadne/tests/services/sshsig.test.ts --timeout 30000
    expect: pass
    timeout: 300
  docs:
    run: bun test packages/ariadne/tests/cli/command-drift.test.ts --timeout 30000
    expect: pass
    timeout: 300
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 4
---
The presence-confirmed approvals design (`ari approve` confirmed by a key touch or Touch ID) needs two foundations before any presence method exists.

First, ari must read the user-presence (UP) and user-verified (UV) flags of an `sk-` signature itself. The `allowed_signers` format has no touch-required option, and `ssh-keygen -Y verify` accepts an sk signature whose UP flag is clear, so a verified signature alone does not prove a touch. This task adds a pure parser, `services/decisions/sshsig.ts`, following OpenSSH's `PROTOCOL.sshsig` and `PROTOCOL.u2f`. It never runs a process, and malformed input gives an error value, never an exception, so `ari verify` cannot crash on a hostile record. Callers parse a signature only after `ssh-keygen -Y verify` accepted it; the authenticator signs over the flags, so changing that byte breaks verification. No caller is wired in this task.

Second, the platform facts that the presence methods rely on are recorded in `docs/design.md`, from probes that do not prompt the person: the JXA LocalAuthentication path through `/usr/bin/osascript` (availability, and the reply block proved with `interactionNotAllowed`), and how the real `ssh-keygen -Y verify` treats sk signatures with UP clear and with a changed flags byte. What only a person can settle (a real Touch ID dialog, a hardware key touch, a Secure Enclave key, the behaviour of Claude Code's `!` prefix) is listed as open, with the command to run.

Tests build sk keys and signatures with `node:crypto` in `tests/helpers/sk-signature.ts`; no test touches a real authenticator, shows a dialog or uses the network. A reviewer verifies with the `sshsig` check, the docs check, and by reading the new section against the probes the design records.
