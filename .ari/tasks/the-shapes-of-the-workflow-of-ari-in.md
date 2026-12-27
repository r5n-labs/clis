---
title: "The shapes of the workflow of ari in Blood"
pack: "basic"
priority: "high"
labels: ["blood-port", "ariadne"]
scope:
  - ariadne/AGENTS.md
lock:
  - ariadne/src/**
  - ariadne/scripts/**
  - ariadne/fixtures/**
  - packages/**
  - clikit/**
depends: ["the-parts-of-the-gates-of-ari-in"]
criteria:
  - id: "AC-1"
    text: "ariadne/AGENTS.md gives the signature and the types of every function of the workflow that another part of the port calls, by the names of the plan"
    checks: [functions]
  - id: "AC-2"
    text: "The guide says that none of them exists yet and that no other part writes a substitute"
    checks: [warning]
  - id: "AC-3"
    text: "No source of ariadne changes, and the guide keeps its other sections"
    checks: [sections, blood]
checks:
  functions:
    run: "for name in evaluate_stage scoped_test_hashes reviewed_state hash_differences create_task start_task check_active complete_stage finish_stage frozen_inputs_changed amend_task block_task resolve_task approve_stage next_action_for tasks_matching show_task note_document context_document done_document; do grep -q \"^priv fn $name[(<]\" ariadne/AGENTS.md || { echo \"$name is missing\"; exit 1; }; done"
    expect: pass
    timeout: 30
  warning:
    run: "grep -q 'Nothing in this section exists yet' ariadne/AGENTS.md && grep -q 'Write no substitute' ariadne/AGENTS.md"
    expect: pass
    timeout: 30
  sections:
    run: "for name in Gates Workflow Recordings Tests; do grep -q \"^## $name\" ariadne/AGENTS.md || { echo \"$name is missing\"; exit 1; }; done"
    expect: pass
    timeout: 30
  blood:
    run: ~/.blood/bin/blood check
    expect: pass
    timeout: 900
invariants:
  - bun biome check
budget:
  attempts: 4
---
Five parts of the port call the workflow, but its bodies wait for context, trust, signed decisions and the processes of agents. This task writes down the agreed shapes now, so that those parts can plan their calls and no two of them invent the same function.

The signatures were compiled once in a throwaway copy, with stand-ins for the types that other parts own. The bodies come with the slice that ports `services/{gates,workflow,documents,task-notes,done-amendment}`.
