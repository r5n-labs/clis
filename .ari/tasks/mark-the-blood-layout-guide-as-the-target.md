---
title: "Mark the Blood layout guide as the target until the workspace lands"
pack: "autonomous"
labels: ["blood-port"]
scope: ["docs/blood-layout.md", ".ari/designs/mark-the-blood-layout-guide-as-the-target.md"]
lock: ["atlas/**", "tools/**", "AGENTS.md", ".github/**"]
depends: []
criteria:
  - id: "AC-1"
    text: "docs/blood-layout.md opens with a `## Status` section, before `## The shape`, saying that it describes the target layout, which the task adding the root `workspace.blood` and the shared `clikit` package establishes, and what is true until then: no `workspace.blood` and no `clikit/`; atlas flat in `atlas/*.blood` with its `toolchain` pin in `atlas/package.blood`, which `tools/github/blood` and the root AGENTS.md read; the `Blood` CI job covering atlas only; and that adding a `workspace.blood` or removing atlas's pin outside that task makes `tools/github/blood` fail with `atlas/package.blood pins no toolchain`"
    checks: [status]
  - id: "AC-2"
    text: "No sentence of docs/blood-layout.md states as present fact what only the target has: the workspace bullet says CI will read the pin from `workspace.blood` once it exists, and the `## CI and scripts` section says its rules apply once the workspace lands; every other rule of the guide is unchanged"
    checks: [tense]
checks:
  status:
    run: "awk '/^## /{print}' docs/blood-layout.md | head -2 | tr '\\n' '|' | grep -qx '## Status|## The shape|' && grep -q 'target layout' docs/blood-layout.md && grep -q 'atlas/package.blood' docs/blood-layout.md && grep -q 'pins no toolchain' docs/blood-layout.md"
    expect: pass
    timeout: 30
  tense:
    run: "! grep -q 'CI reads the pin from' docs/blood-layout.md && grep -q 'once the workspace lands' docs/blood-layout.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
budget:
  attempts: 3
---
docs/blood-layout.md came from feat/blood-layout and describes a workspace (`workspace.blood`, `clikit/`, atlas under `src/` without its own pin) that does not exist yet, in the present tense. An agent following it today would add a `workspace.blood` or remove atlas's pin and break the Blood CI action. Mark the guide as the target and state the current state, without changing any layout rule.

Verify by reading the `## Status` section against `atlas/package.blood`, `tools/github/blood/action.yml` and the root AGENTS.md pin row.
