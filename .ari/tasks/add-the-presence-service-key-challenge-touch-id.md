---
title: "Add the presence service: key challenge, Touch ID and a paste-safe terminal line"
pack: "autonomous"
scope:
  - packages/ariadne/src/services/presence/**
  - packages/ariadne/src/services/decisions/git-signing.ts
  - packages/ariadne/src/services/decisions/sign.ts
  - packages/ariadne/src/services/decisions/verify-signature.ts
  - packages/ariadne/tests/services/presence*.test.ts
  - packages/ariadne/tests/cli/presence*.test.ts
  - packages/ariadne/tests/helpers/presence.ts
  - packages/ariadne/tests/helpers/presence-probe.ts
  - packages/ariadne/tests/helpers/sk-signer.ts
  - packages/ariadne/tests/helpers/sk-signature.ts
  - packages/ariadne/docs/design.md
  - packages/ariadne/AGENTS.md
lock:
  - packages/ariadne/src/services/decisions/payload.ts
  - packages/ariadne/src/services/decisions/sshsig.ts
  - packages/ariadne/src/services/workflow.ts
  - packages/ariadne/src/commands/approve.ts
  - packages/ariadne/src/commands/approve-confirm.ts
depends: []
criteria:
  - id: "AC-1"
    text: "The key method counts only when git's SSH signing setup qualifies and user.signingkey comes from the global or system git config (gpg.ssh.program already must), and the key type starts with sk-: tests with a GIT_CONFIG_GLOBAL fixture show an sk key in the global config selects key, the same key set in the repository's .git/config does not (selection moves on to Touch ID), a global non-sk key does not, and a repository-scoped gpg.ssh.program keeps refusing as today; git-signing.ts exports the scope rule that both use"
    checks: [presence]
  - id: "AC-2"
    text: "The key challenge signs one message in the namespace ari-presence that holds the batch digest and a fresh 32-byte random nonce (64 hex characters, different on every call) with the configured program and key, verifies it with ssh-keygen -Y verify against a temporary allowed_signers whose only line is 'ari-presence namespaces=\"ari-presence\" <configured public key>', then requires the parsed sk user-presence flag (and user-verified when required): tests with the stand-in sk signer (tests/helpers/sk-signer.ts as gpg.ssh.program in the global config) accept flags 0x01, refuse 0x00 with ApprovePresenceMissing, refuse 0x01 and accept 0x05 when user verification is required, refuse a signature by another key with ApprovePresenceMissing, and leave git status and every file of the repository unchanged; a test asserts that no file under src names check-novalidate"
    checks: [presence, decisions]
  - id: "AC-3"
    text: "The Touch ID provider builds its command from constants: the program is the absolute /usr/bin/osascript and no parameter, variable or configuration changes it; the script is one constant JXA text that uses LAPolicyDeviceOwnerAuthenticationWithBiometrics only (no password fallback, owner decision O2), runs canEvaluatePolicy and evaluatePolicy with a reply block and a run-loop spin, and calls invalidate; the reason and the mode reach it as arguments, never spliced into the script; its environment holds only HOME, PATH=/usr/bin:/bin and LANG (when set); the run is bounded by TOUCH_ID_TIMEOUT_MS = 60000; LAError codes map to confirmed, refused (user cancel, failed, system or app cancel, timeout) or unavailable (not available, not enrolled, lockout, not interactive, passcode not set, any other code or unreadable output); unit tests pin the command and the mapping, and on macOS a test runs the real script in its check mode and in a non-interactive mode that ends with LAErrorNotInteractive, so no dialog appears"
    checks: [presence]
  - id: "AC-4"
    text: "The terminal method refuses unless stdin and stdout are terminals (ApproveNeedsTerminal), reads in raw mode instead of clack or readline, discards what was typed before the prompt and says how many bytes it discarded, accepts only a whole line y or yes (any case), and refuses every other answer, an empty line, Ctrl-C, Ctrl-D, and a line followed by more input (a paste) with ApproveNotConfirmed; pseudo-terminal tests through tests/helpers/presence-probe.ts show y and yes confirm, n, an empty line and --yes refuse, a y typed before the prompt is discarded and does not answer it, and a pasted 'y' plus a second line refuses"
    checks: [terminal]
  - id: "AC-5"
    text: "Selection: without ~/.ari/confirm.json the order is key, then Touch ID, then terminal; with a valid confirm.json ({ v: 1, method: key or touch-id, publicKey, requireVerified, setAt }, closed keys, read with the repository's validation helpers) only that method is used and an unavailable method, a key that differs from its publicKey, or an unreadable or invalid file fails with ApprovePresenceUnavailable and a hint naming the other methods, never falling back; no environment variable other than HOME, no .ari/config.json key and no repository git config changes the choice (tests set ARI_PRESENCE-like variables, ARI_TEST_PRESENCE in the product's own process and an ari.presence git key and see the same method)"
    checks: [presence, terminal]
  - id: "AC-6"
    text: "The seam: src/services/presence/providers.ts exports PRESENCE_PROVIDERS, a record whose touchId provider the tests replace; ARI_TEST_PRESENCE (accept, cancel, unavailable) is read only by tests/helpers/presence.ts, which the probe entry tests/helpers/presence-probe.ts applies before it runs the service, and no file under src reads it (a test asserts both); no command uses the service yet and approve's typed confirmation is unchanged (locked files); docs/design.md describes the presence methods, their order, their failure tags and the seam, and AGENTS.md names services/presence/; bun check, bun biome check and lint:size pass"
    checks: [presence, terminal, docs]
checks:
  presence:
    run: bun test packages/ariadne/tests/services/presence.test.ts packages/ariadne/tests/services/presence-key.test.ts packages/ariadne/tests/services/presence-touch-id.test.ts --timeout 30000
    expect: pass
    timeout: 600
  terminal:
    run: bun test packages/ariadne/tests/cli/presence-terminal.test.ts --timeout 30000
    expect: pass
    timeout: 600
  decisions:
    run: bun test packages/ariadne/tests/services/decisions.test.ts packages/ariadne/tests/services/sshsig.test.ts packages/ariadne/tests/cli/decisions-sign.test.ts packages/ariadne/tests/cli/decisions-verify.test.ts --timeout 30000
    expect: pass
    timeout: 900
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
The presence-confirmed approvals need one service that asks a person to prove they are there before a decision is recorded, with three methods in order of strength:

- `key`: the person's SSH signing key is a security key (`sk-`, a FIDO key or a Secure Enclave key). ari signs a one-time challenge in the namespace `ari-presence`, verifies it against the configured public key alone, and reads the user-presence flag from the signature with the SSHSIG parser of the previous task, because `ssh-keygen -Y verify` accepts a signature made without a touch. The key and the signing program must come from the global or system git config, so a process in the repository cannot point ari at another key.
- `touch-id`: a system Touch ID dialog through the SIP-protected `/usr/bin/osascript`, biometrics only (owner decision O2), with a constant script and the reason passed as an argument.
- `terminal`: a y/N line in a real terminal that is safe against pastes and typed-ahead input, a speed bump and not authentication.

Without `~/.ari/confirm.json` the first available method is used. With it, only the method it names, never a fallback. No environment variable (other than `HOME`, which locates the file) and no repository configuration picks or skips a method.

No command uses the service yet; the next task wires it into `ari approve`, and a later one adds `ari install --presence`, which writes `confirm.json`. So the tests reach the service in-process and through a test-only probe entry (`tests/helpers/presence-probe.ts`) that runs it as a real process under a pseudo-terminal. No test shows a Touch ID dialog, touches a key or uses the network: Touch ID is faked through `PRESENCE_PROVIDERS` (on macOS the real script runs only in its check and non-interactive modes) and the key method uses a stand-in `sk` signer built on `node:crypto` with the real `ssh-keygen -Y verify`.
