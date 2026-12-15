---
title: "Report and set up decision signing in doctor and install"
pack: "autonomous"
scope:
  - packages/ariadne/src/services/doctor/**
  - packages/ariadne/src/commands/doctor.ts
  - packages/ariadne/src/commands/doctor-render.ts
  - packages/ariadne/src/services/install/**
  - packages/ariadne/src/commands/install.ts
  - packages/ariadne/src/commands/install-prompts.ts
  - packages/ariadne/src/commands/install-render.ts
  - packages/ariadne/src/commands/install-check.ts
  - packages/ariadne/src/services/decisions/**
  - packages/ariadne/src/services/hooks/json-edit.ts
  - packages/ariadne/src/services/hooks/shell-policy.ts
  - packages/ariadne/tests/cli/doctor-signing.test.ts
  - packages/ariadne/tests/cli/install-signing.test.ts
  - packages/ariadne/tests/cli/doctor.test.ts
  - packages/ariadne/tests/cli/local-knowledge.test.ts
  - packages/ariadne/tests/hooks/people-only.test.ts
  - packages/ariadne/tests/helpers/**
  - packages/ariadne/docs/reference.md
  - packages/ariadne/docs/design.md
  - packages/ariadne/README.md
  - packages/ariadne/AGENTS.md
  - SECURITY.md
  - .ari/designs/report-and-set-up-decision-signing-in-doctor.md
lock:
  - packages/ariadne/tests/cli/install.test.ts
  - packages/ariadne/tests/cli/install-interactive.test.ts
  - packages/ariadne/tests/cli/install-check.test.ts
  - packages/ariadne/tests/cli/install-setup.test.ts
  - packages/ariadne/tests/cli/install-surface.test.ts
  - packages/ariadne/tests/cli/install-summary.test.ts
  - packages/ariadne/tests/services/install-planner.test.ts
  - packages/ariadne/tests/services/install-apply.test.ts
  - packages/ariadne/tests/cli/decisions-sign.test.ts
  - packages/ariadne/tests/cli/decisions-gate.test.ts
  - packages/ariadne/tests/cli/decisions-verify.test.ts
  - packages/ariadne/tests/cli/decisions-replay.test.ts
depends:
  - sign-decisions-with-ssh-keys-and-verify-them
criteria:
  - id: "AC-1"
    text: "ari doctor has a check named 'decision signing' right after 'trust', and lists it after 'trust' among the skipped checks outside a repository and when the configuration is missing or cannot be read; with decisions.signing off or absent it warns 'decisions.signing is off: an agent that edits .ari/tasks can forge approvals, answers and accepted contracts' with the fix 'ari install --signing'; with signing required it fails only on problems of the repository (.ari/allowed_signers missing or holding a line it cannot read, or ssh-keygen not on an absolute PATH entry) and warns 'you cannot record decisions here: <reason>' when git cannot sign (the reason of the signing setup, a gpg.ssh.program in the repository's own git config included) or when the file lists no key for user.email in the namespace ari-decision; it warns when the signing key is not an sk- key ('your signing key (<type>) needs no touch, so any process running as you, an agent included, can sign with it') and otherwise passes, naming the principal, the key type, its SHA256 fingerprint and the signing program with the git config scope it comes from; it writes nothing"
    checks: [doctor-signing, doctor-unchanged]
  - id: "AC-2"
    text: "ari install --signing plans and applies a signing target: it sets decisions.signing to required in .ari/config.json through the comment-keeping JSON edit and appends '<user.email> namespaces=\"ari-decision\" <key type> <key>' to .ari/allowed_signers when no line holds that principal and key; given alone it plans only that target; it needs stdin and stdout to be terminals (Exit tag InstallSigningNeedsTerminal otherwise, before anything is written) except with --dry-run or --check, together with --yes it is a usage error (exit 2), and on a terminal it applies only after the install's own confirmation; it refuses with a hint naming the git settings when git cannot sign with SSH, --dry-run and --check show the plan without writing, and a second run reports the target unchanged; any field it adds to InstallState or InstallAnswers is optional, and absent means no signing"
    checks: [install-signing, install-unchanged]
  - id: "AC-3"
    text: "Interactive ari install asks 'Require a signature on people's decisions?' (default no) only when git can sign with SSH and signing is not yet required, --yes never turns signing on, and every existing install plan, prompt sequence and summary is unchanged when git has no SSH signing key"
    checks: [install-signing, install-unchanged]
  - id: "AC-4"
    text: "The shell hook refuses 'ari install --signing' (and 'ariadne install --signing', with or without other flags) from an agent as a people-only action whose reason asks a person to run it, while it still allows every other ari install form"
    checks: [hooks-people]
  - id: "AC-5"
    text: "docs/reference.md (doctor, install, the people-only commands), docs/design.md and the README describe the doctor check, ari install --signing and its terminal rule; packages/ariadne/AGENTS.md lists ari install --signing among the people-only actions that the shell hook denies; the command drift test passes"
    checks: [install-signing, drift]
checks:
  doctor-signing:
    run: bun test packages/ariadne/tests/cli/doctor-signing.test.ts --timeout 30000
    expect: pass
    timeout: 300
  install-signing:
    run: bun test packages/ariadne/tests/cli/install-signing.test.ts --timeout 30000
    expect: pass
    timeout: 300
  hooks-people:
    run: bun test packages/ariadne/tests/hooks/people-only.test.ts packages/ariadne/tests/hooks/shell.test.ts --timeout 30000
    expect: pass
    timeout: 300
  doctor-unchanged:
    run: bun test packages/ariadne/tests/cli/doctor.test.ts packages/ariadne/tests/cli/doctor-run.test.ts packages/ariadne/tests/cli/import-hint.test.ts packages/ariadne/tests/cli/agents-block.test.ts packages/ariadne/tests/cli/legacy-integrations.test.ts packages/ariadne/tests/cli/import-apply.test.ts packages/ariadne/tests/cli/local-knowledge.test.ts packages/ariadne/tests/cli/uninstall.test.ts packages/ariadne/tests/cli/run-outcomes-surface.test.ts packages/ariadne/tests/cli/run-watch-usage.test.ts --timeout 30000
    expect: pass
    timeout: 1200
  install-unchanged:
    run: bun test packages/ariadne/tests/cli/install.test.ts packages/ariadne/tests/cli/install-interactive.test.ts packages/ariadne/tests/cli/install-check.test.ts packages/ariadne/tests/cli/install-setup.test.ts packages/ariadne/tests/cli/install-surface.test.ts packages/ariadne/tests/cli/install-summary.test.ts packages/ariadne/tests/cli/install-paths.test.ts packages/ariadne/tests/cli/install-opencode.test.ts packages/ariadne/tests/services/install-planner.test.ts packages/ariadne/tests/services/install-apply.test.ts packages/ariadne/tests/cli/decisions-sign.test.ts packages/ariadne/tests/cli/decisions-gate.test.ts packages/ariadne/tests/cli/decisions-verify.test.ts packages/ariadne/tests/cli/decisions-replay.test.ts --timeout 30000
    expect: pass
    timeout: 1200
  drift:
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
Signed decisions only help in a repository that turns them on, and a key that needs no presence gives an agent the same power as the person. This task makes ari doctor say when decisions are unsigned, which person on which machine cannot record decisions and why, and when the signing key needs no touch, and lets a person (never an agent: it needs a terminal and the shell hook denies it) turn signing on with ari install --signing, which sets decisions.signing to required and lists the person's SSH signing key in .ari/allowed_signers.

Verify in a fixture with an ed25519 test key configured for git: ari doctor warns that signing is off; ari install --signing with piped stdio refuses, and in a pseudo-terminal writes the configuration and the allowed signers line; ari doctor then warns only that the key is not an sk- key.
