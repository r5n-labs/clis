---
kind: "fact"
scope: []
sources: []
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-21"
---
Presence tests: fake Touch ID only through PRESENCE_PROVIDERS.touchId (tests/helpers/presence.ts fakeTouchId, or applyTestPresence with ARI_TEST_PRESENCE in a spawned entry such as tests/helpers/presence-probe.ts); drive the key method with tests/helpers/sk-signer.ts skSignerFixture set as gpg.ssh.program and user.signingkey in the global git config (ARI_TEST_SK_FLAGS sets the flags); test the raw-mode terminal line under Bun.Terminal, where bytes written before the prompt are discarded.
