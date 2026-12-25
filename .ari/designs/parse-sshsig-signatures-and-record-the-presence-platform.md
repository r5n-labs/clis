# Parse SSHSIG signatures and record the presence platform facts

## Problem

The planned presence-confirmed approvals let a person confirm `ari approve` with a touch of a hardware key (an `sk-` key) or with Touch ID. Two things are missing before any presence method can be built.

1. ari cannot tell whether a signature was made with a touch. `ssh-keygen -Y verify` accepts an `sk-` signature whose user-presence (UP) flag is clear: a key made with `-O no-touch-required` signs without a touch, and the `allowed_signers` format has no option to refuse that. The flag sits inside the signature blob, so ari must read it itself. Nothing in the code parses an SSHSIG blob today; `services/decisions/` only shells out to `ssh-keygen`.
2. The presence methods depend on platform behaviour that nobody has recorded: whether `/usr/bin/osascript -l JavaScript` can drive LocalAuthentication, what `ssh-keygen -Y verify` does with a clear UP flag, and what Claude Code's `!` prefix provides. The owner's final design lists these as a spike whose results decide whether the Touch ID method exists at all.

## Context

- `services/decisions/` signs (`sign.ts`, `ssh-keygen -Y sign -n ari-decision`) and verifies (`verify-signature.ts`, `ssh-keygen -Y verify` against `.ari/allowed_signers`). Both are locked by this contract and stay unchanged; the payload format (`payload.ts`, v1) is locked too, because nothing new may become authority for verify.
- OpenSSH `PROTOCOL.sshsig`: the armoured blob holds `byte[6] "SSHSIG"`, `uint32 version` (1), `string publickey`, `string namespace`, `string reserved`, `string hash_algorithm`, `string signature`. `PROTOCOL.u2f`: an sk signature holds `string sigtype`, `string sigbytes`, `byte flags`, `uint32 counter`; the authenticator signs `sha256(application) || flags || counter || sha256(data)` (Ed25519 directly, ECDSA over its SHA-256), so a changed flags byte breaks verification. `webauthn-sk-ecdsa-sha2-nistp256@openssh.com` adds origin, client data and extensions after the counter; `ssh-keygen -Y sign` never makes it.
- The owner decisions for this work: Touch ID uses biometrics only (O2); no FIDO attestation check, the presence policy relies on the owner listing only hardware keys (O6); this repository is not switched to the `presence` policy (O7).
- Probes already run for this design (no prompt, no network), on macOS 27.2.1, arm64, Apple `OpenSSH_10.5p1, LibreSSL 3.3.6`:
  - `osascript -l JavaScript` with `ObjC.import("LocalAuthentication")`, `canEvaluatePolicyError(LAPolicyDeviceOwnerAuthenticationWithBiometrics)`: `{"ok":true,"code":0,"biometryType":"1"}` in 0.07 s, also under `env -i HOME=… PATH=/usr/bin:/bin LANG=…` with stdin from `/dev/null`, from the agent's Bash tool.
  - `evaluatePolicyLocalizedReasonReply` with `interactionNotAllowed = true` and an `NSRunLoop` spin: the reply block ran and returned `{"ok":false,"code":"-1004"}` (LAErrorNotInteractive) in 0.2 s, with no dialog. The code arrives as a string through the bridge.
  - Signatures built with `node:crypto` in the u2f layout for both sk key types and flags 0x01, 0x00 and 0x05: `ssh-keygen -Y verify` printed `Good "ari-presence" signature … with ED25519-SK key` (and `ECDSA-SK`) and exited 0 for all six, UP clear included. With the flags byte changed after signing it exited 255 (`incorrect signature` for Ed25519, `error in libcrypto` for ECDSA).
  - `ssh -Q key` lists `sk-ssh-ed25519@openssh.com` and `sk-ecdsa-sha2-nistp256@openssh.com`; `/usr/lib/ssh-keychain.dylib` exists and `sc_auth` offers `create-ctk-identity … -t bio`; `sc_auth list-ctk-identities` lists none. `/usr/bin/ssh-keygen` names `SSH_SK_PROVIDER` and links no libfido2.
  - The local Docker images (`oven/bun:1.4.5`, a Debian image) have no `ssh-keygen`, so the Linux check is left to CI: the `Linux Tests` job runs this task's integration test against ubuntu-latest's `ssh-keygen`.
- Knowledge consulted:
  - ari-verify-all-attests-a-signature: verify compares principals and keys through `allowed_signers`, never the key embedded in the blob; the parser must not become a second source of key trust, so it reports facts only.
  - r5n-cli-core-testing-is-test: test-only modules must never reach a bundle, which is why AC-4 builds the bundle and looks for the helper's marker.
  - the-command-drift-test-reads-every: new prose in `docs/design.md` must not start a quoted span with `ari <word>` unless it names a real command.
  - no-source-or-test-file-may: files stay under 1000 lines; `docs/design.md` is Markdown and not counted, but the new section stays short.
  - biome-s-usehookattoplevel-treats-every-function: helper names must not start with `use`.

## Options

1. **Pure TypeScript parser over the decoded bytes (chosen).** A small reader with bounds-checked `uint32`, `string` and `byte` reads, returning `{ error }` values. Costs about 150 lines and a careful truncation test; no dependency, no process, works the same in `ari done`, `ari verify` and CI.
2. **Ask `ssh-keygen` for the flags.** `ssh-keygen -Y verify` prints the counter and flags only at debug verbosity (`-v`), in a format that is not an interface and varies between versions; it would also put a subprocess and stderr parsing into verify. Rejected.
3. **Use a dependency (an SSH library).** Violates the zero-runtime-dependency rule of the CLIs and pulls a large surface into verify for one byte. Rejected.

For the test signatures: build them with `node:crypto` (chosen), or generate real sk keys with `ssh-keygen -t ed25519-sk`, which needs an authenticator and a touch and is impossible in CI.

For the spike facts: probe what can be probed without prompting (chosen), or ask the person now. The design states which facts remain open; nothing in this task depends on them, and the presence-methods task builds the Touch ID provider on the verified JXA path and keeps it behind a fake in tests.

## Decision

Option 1.

- `sshsigEvidence(armoured: string): SshsigResult`, where `SshsigResult = { evidence: SshsigEvidence; error: null } | { evidence: null; error: string }` and `SshsigEvidence = { keyType, namespace, hashAlgorithm, sk: { userPresent, userVerified, counter } | null }`.
- Armour: trim, split lines, the first must be `-----BEGIN SSH SIGNATURE-----` and the last `-----END SSH SIGNATURE-----`; the body lines joined must match the base64 alphabet with optional padding, else `error`.
- A `ByteReader` closure over a `Uint8Array` offers `byte()`, `uint32()` and `bytes()` (a `uint32` length then that many bytes), each returning `null` past the end; the parser maps the first `null` to an error naming the field (`"the signature ends inside <field>"`).
- Outer checks: magic `SSHSIG`, version 1, no trailing bytes. The public key's type is the first string inside `publickey`.
- Inner: `sigtype`, `sigbytes`; when the public key type is `sk-ssh-ed25519@openssh.com` the sigtype must equal it; when it is `sk-ecdsa-sha2-nistp256@openssh.com` the sigtype is that or its `webauthn-` variant; then `flags` and `counter`. Plain sk types allow no trailing bytes, as OpenSSH refuses them; the webauthn variant's extra fields are skipped. A non-sk public key whose sigtype is an sk type, or an sk key with a plain sigtype, is an error. Any other key type gives `sk: null`.
- Flags: `USER_PRESENT_FLAG = 0x01`, `USER_VERIFIED_FLAG = 0x04`, as named constants.
- Text decoding uses `TextDecoder` with `fatal: true`, so invalid UTF-8 in a type or namespace is an error value.
- `tests/helpers/sk-signature.ts` exports `SK_SIGNATURE_MARKER`, `skKey(kind)` (Ed25519 or P-256 key pair from `node:crypto`, returning the private `KeyObject`, the public SSH line and the key type) and `skSignature({ key, namespace, message, flags, counter, application })` that returns the armoured blob, plus a `withFlags(armoured, flags)` that rewrites the flags byte after signing. The test also writes the real ssh-keygen ed25519 key and signature for the non-sk case.
- `tests/services/sshsig.test.ts`: unit tests (AC-1, AC-2), integration tests with the real `ssh-keygen` in a `mkdtempSync` directory removed in `afterEach` and an environment with `GIT_CONFIG_*` untouched (AC-3), the source-grep test and an in-memory `Bun.build` of `src/cli.ts` checked for the marker (AC-4).
- `docs/design.md`: a `### Platform facts for presence` subsection at the end of Security, listing the probes of the Context with commands and results, the open facts with the command a person runs, and the rule that the presence policy relies on the owner listing only hardware keys (O6).

## Acceptance criteria

- AC-1: `sshsigEvidence` returns the key type, namespace, hash algorithm and the sk flags and counter for both sk key types with flags 0x00, 0x01 and 0x05, and `sk: null` for a real ssh-keygen Ed25519 signature.
- AC-2: bad armour, bad base64, wrong magic, version 2, mismatched sigtype, trailing bytes and every truncation point of both sk blobs give an error value with a reason; nothing throws.
- AC-3: the helper's signatures pass the real `ssh-keygen -Y verify` for every flags value, UP clear included, and fail once the flags byte changes, for both key types.
- AC-4: `sshsig.ts` names no process or file API, and the in-memory bundle of `src/cli.ts` lacks the helper's marker.
- AC-5: `docs/design.md` records the probed platform facts with commands and results, lists the open facts with the command a person runs to settle each, and nothing else under `src` changes.

## Scope

- New: `packages/ariadne/src/services/decisions/sshsig.ts`, `packages/ariadne/tests/services/sshsig.test.ts`, `packages/ariadne/tests/helpers/sk-signature.ts`.
- Changed: `packages/ariadne/docs/design.md` (one subsection under Security).
- Untouched: everything else under `src`, the locked `payload.ts`, `sign.ts` and `verify-signature.ts`, the record schema, verify and every command. No caller uses the parser yet; the presence-methods and signing-presence-policy tasks wire it in.

## Risks and open questions

- **Stricter than OpenSSH.** Refusing trailing bytes in the outer blob may refuse a blob that `ssh-keygen` accepts. That fails closed (no presence evidence), never open, and no ssh-keygen version writes such a blob.
- **The integration test pins OpenSSH behaviour** (UP clear accepted). If a future OpenSSH starts refusing UP clear under `-Y verify`, the test fails and tells us the extra parsing is now belt and braces; that is the information we want, not noise.
- **Open facts that need a person** (recorded in the docs, settled before the Touch ID and key methods are relied on): a real Touch ID dialog from a terminal, from Claude Code's `!` prefix and from its Bash tool, with ok and cancel; whether `!` commands pass PreToolUse hooks, have a controlling terminal and show stderr before a dialog; whether Apple's `ssh-keygen` signs with a USB sk key without `SSH_SK_PROVIDER`; whether an `sc_auth create-ctk-identity -t bio` key used through `/usr/lib/ssh-keychain.dylib` signs as `sk-ecdsa` with UP set after Touch ID. None blocks this task: the JXA path was proved to reach the reply block, so the Touch ID method is kept.
- **The Linux ssh-keygen** was not run locally; CI's Linux job runs the same integration test.
