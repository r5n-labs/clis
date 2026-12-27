---
title: "Take an installation away and permit agents in Blood"
pack: "basic"
priority: "high"
labels: ["blood-port", "ariadne"]
scope:
  - ariadne/**
lock:
  - packages/**
  - clikit/**
  - atlas/**
  - sisyphus/**
  - hydra/**
  - argus/**
depends: ["run-ari-install-for-a-user-in-blood", "take-away-what-ari-installed-in-blood"]
criteria:
  - id: "AC-1"
    text: "For made-up projects, homes and command lines ari uninstall gives back the same files, prints the same text and the same document and ends with the same exit code as in TypeScript, also with --dry-run"
    checks: [taking, recordings]
  - id: "AC-2"
    text: "Without --yes or a terminal, for a user without a terminal, inside an unattended run, or with options that do not fit together, nothing is taken away, and the message is the one of TypeScript"
    checks: [taking, recordings]
  - id: "AC-3"
    text: "A person at a terminal sees what goes and is asked before anything goes, and nothing changes when they say no or give up"
    checks: [taking, recordings]
  - id: "AC-4"
    text: "ari install --presence lets agents start the approval dialog only after a key press and a confirmation by the method that it names, and is refused with the message of TypeScript for an agent, inside a run, with another home, without a terminal, without a method and beside any other option; ari uninstall --presence takes the permission back and asks nothing"
    checks: [permission, recordings]
  - id: "AC-5"
    text: "Every test that takes something away checks before each command line that the home lies inside its own temporary directory, on both sides, and no test asks a real person for their presence"
    checks: [taking, permission, homes]
  - id: "AC-6"
    text: "The stories of ari install in a project cover a blocked step behind others, a machine without agents, settings that went missing, a pass that a note made, and the warnings beside --signing"
    checks: [installing]
  - id: "AC-7"
    text: "The Blood code passes the type check and lint with no finding, every wait goes through the platform, and ariadne/AGENTS.md describes the functions"
    checks: [blood, waits, guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  taking:
    run: "sh ariadne/scripts/test.sh -k uninstalling"
    expect: pass
    timeout: 1800
  permission:
    run: "sh ariadne/scripts/test.sh -k permission:"
    expect: pass
    timeout: 1800
  installing:
    run: "sh ariadne/scripts/test.sh -k installing:"
    expect: pass
    timeout: 1800
  recordings:
    run: "test -s ariadne/fixtures/typescript/uninstalling.txt && test -s ariadne/fixtures/typescript/permission.txt"
    expect: pass
    timeout: 30
  homes:
    run: "grep -q 'require_story_inside' ariadne/src/services/install/state_tests.blood && grep -q 'requireOwnHome' ariadne/scripts/reference-permission.ts && grep -q 'Presence.StandIn' ariadne/src/testing/helper.blood"
    expect: pass
    timeout: 30
  waits:
    run: "bun test ariadne/scripts/waits.test.ts --timeout 30000"
    expect: pass
    timeout: 120
  guides:
    run: "grep -q 'run_uninstall' ariadne/AGENTS.md && grep -q 'allow_agents' ariadne/AGENTS.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 3
---
Port what a person types to take an installation away, and to let agents start the approval dialog: `commands/uninstall.ts`, `commands/uninstall-render.ts` and `commands/install-presence.ts` of `packages/ariadne`. The services that plan and remove are there since `take-away-what-ari-installed-in-blood`, those that ask for the presence of a person since the approvals.

The task also closes gaps that broken rules found in the stories of `ari install` in a project, and lets the guard of the stories read each directory only once for each question.

No test opens the real dialog of Touch ID or asks for a real security key: a stand-in plays the person. That a real key confirms the permission is therefore not covered here.

A reviewer runs `sh ariadne/scripts/test.sh -k uninstalling -k permission:` and reads the stories in `src/commands/uninstall/uninstalling_tests.blood` and `src/commands/install/permission_tests.blood`.
