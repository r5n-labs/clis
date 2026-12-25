---
title: "Add the root Blood workspace and the shared clikit library"
pack: "autonomous"
priority: "normal"
scope:
  - workspace.blood
  - clikit/**
  - atlas/package.blood
  - atlas/scripts/build-release.sh
  - atlas/AGENTS.md
  - atlas/docs/release.md
  - tools/github/blood/**
  - tools/scripts/blood-install.test.ts
  - tools/scripts/workflows.test.ts
  - tools/scripts/release-workflow-units.test.ts
  - tools/AGENTS.md
  - AGENTS.md
  - .github/AGENTS.md
  - .github/workflows/ci.yml
  - .gitignore
  - docs/blood-layout.md
  - .ari/designs/add-the-root-blood-workspace-and-the-shared.md
lock:
  - packages/**
  - .github/workflows/release.yml
  - .github/workflows/release-pr.yml
depends: []
criteria:
  - id: "AC-1"
    text: "A root `workspace.blood` lists the members `clikit` and `atlas` and pins `toolchain: \"0.0.19\"`; `atlas/package.blood` no longer pins a toolchain (Blood refuses the field in a member once a workspace exists); `atlas/scripts/build-release.sh` reads the pin from `workspace.blood`, and `tools/github/blood` does by default and, given a member's `package.blood` that pins none (as the release workflow's binary jobs pass `<root>/package.blood`), from the nearest `workspace.blood` above it, which `tools/scripts/release-workflow-units.test.ts` pins; `tools/scripts/blood-install.test.ts` reads the pin from `workspace.blood` too and still passes; the root `.gitignore` ignores the store a root-level Blood command writes, and `clikit/.gitignore` the store and build output inside `clikit/`"
    checks: [pin, install, units, release]
  - id: "AC-2"
    text: "`clikit/` is a Blood library (`name: \"clikit\"`, `src: \"src\"`, `ffi: Ffi {}`), every file of it in `namespace clikit`, laid out as `docs/blood-layout.md` describes and holding the pieces every Blood CLI shares, generalised from atlas without changing what atlas would print: the typed `Fault` (tag, message, hint, exit code, causes) with its constructors; the `Outcome` and the JSON and text documents it and a `Fault` are written as; the command-line shell over `std.cli` driven by a CLI's own description (name, version, description, command docs, exit codes, retired paths and an optional passthrough command): `--help --json` documents, the exit-code text, the raw-argument scan for `--json` and retired paths, the retired-path fault, the version output and usage-error wording that never quotes an operand or value; the `Sys` service with `Sys.Live` and `Sys.Fixed`; and harness helpers in `*_tests.blood` files that turn a captured in-process run or a spawned binary into one result (exit code, stdout, stderr) and read fields of JSON documents"
    checks: [clikit, namespace, check, lint]
  - id: "AC-3"
    text: "Every clikit test is named with the `clikit:` prefix and `sh clikit/scripts/test.sh` runs exactly those tests, all passing with none refused, covering each piece of AC-2: fault constructors, the fault and outcome documents and their exit codes, a broken stdout pipe, the scan of short clusters, `--` and passthrough operands, retired matches, every usage-error wording, the help and version documents, `Sys.Fixed` and `Sys.Live` on a real file, and the spawn helper on a real process"
    checks: [clikit]
  - id: "AC-4"
    text: "Atlas behaves exactly as before: its whole suite passes with no test failed, skipped or refused, the launcher test passes, the release build stays within its 1.5 MB budget, and `blood check` and `blood lint` at the repository root report no findings for either member"
    checks: [suite, launcher, release, check, lint]
  - id: "AC-5"
    text: "CI's `Blood` job runs `blood check` and `blood lint` at the repository root, covering every member, and `sh clikit/scripts/test.sh` before the atlas steps; `tools/scripts/workflows.test.ts` pins that order and still passes every other guarantee"
    checks: [workflows]
  - id: "AC-6"
    text: "The guides match: `docs/blood-layout.md` describes the layout as built, including that a CLI's `clikit` `Dep` needs `allow_ffi: true`, that `domain/` may read through `std.sys.Fs`, that a command with several files gets a folder (`commands/run/`), one namespace per package, and that `blood test <member>` also picks the dependents' tests, so clikit's script filters with `-k`; the root `AGENTS.md` names `workspace.blood` as the home of the Blood pin and stays under 150 lines; `tools/AGENTS.md`, `.github/AGENTS.md`, `atlas/AGENTS.md` and `atlas/docs/release.md` name `workspace.blood` wherever they named the pin in `atlas/package.blood`, and `.github/AGENTS.md` describes the root check and the clikit step of the `Blood` job"
    checks: [guides, layout-doc, stale]
checks:
  pin:
    run: grep -q '^ *toolchain. "0.0.19"$' workspace.blood && grep -q '^ *members. \["clikit", "atlas"\]$' workspace.blood && ! grep -q toolchain atlas/package.blood && grep -q '^    default. workspace.blood$' tools/github/blood/action.yml && grep -q workspace.blood atlas/scripts/build-release.sh && grep -qx '/.blood/' .gitignore && grep -qx '.blood/' clikit/.gitignore && grep -qx '.build/' clikit/.gitignore
    expect: pass
    timeout: 60
  install:
    run: bun test tools/scripts/blood-install.test.ts --timeout 30000
    expect: pass
    timeout: 600
  units:
    run: bun test tools/scripts/release-workflow-units.test.ts --timeout 30000
    expect: pass
    timeout: 600
  namespace:
    run: "grep -q 'name: \"clikit\"' clikit/package.blood && grep -q 'src: \"src\"' clikit/package.blood && grep -q 'ffi: Ffi {}' clikit/package.blood && for f in $(find clikit/src -name '*.blood'); do [ \"$(grep -c '^namespace ' \"$f\")\" = 1 ] && [ \"$(head -n 1 \"$f\")\" = 'namespace clikit' ] || { echo \"$f\"; exit 1; }; done"
    expect: pass
    timeout: 60
  clikit:
    run: "n=$(cat $(find clikit/src -name '*_tests.blood') | grep -c '^test \"clikit: ') && other=$(cat $(find clikit/src -name '*.blood') | grep '^ *test \"' | grep -vc '^test \"clikit: ') ; out=$(sh clikit/scripts/test.sh 2>&1); status=$?; printf '%s\\n' \"$out\" | tail -n 30; [ \"$status\" = 0 ] && [ \"$other\" = 0 ] && [ \"$n\" -gt 0 ] && printf '%s\\n' \"$out\" | grep -Eq \"^ok listed=0 picked=$n executed=[0-9]+ passed=$n failed=0 skipped=0 refused=0( cached=[0-9]+)?$\""
    expect: pass
    timeout: 1200
  check:
    run: "out=$(blood check 2>&1); status=$?; printf '%s\\n' \"$out\" | tail -n 30; [ \"$status\" = 0 ] && printf '%s\\n' \"$out\" | tail -n 1 | grep -qx 'ok: check'"
    expect: pass
    timeout: 900
  lint:
    run: "out=$(blood lint 2>&1); status=$?; printf '%s\\n' \"$out\" | tail -n 30; [ \"$status\" = 0 ] && printf '%s\\n' \"$out\" | tail -n 1 | grep -qx 'ok: 0 lint findings'"
    expect: pass
    timeout: 900
  suite:
    run: "out=$(sh atlas/scripts/test.sh 2>&1); status=$?; printf '%s\\n' \"$out\" | tail -n 40; line=$(printf '%s\\n' \"$out\" | grep -E '^ok listed=0 picked=' | tail -n 1); picked=$(printf '%s' \"$line\" | sed -E 's/.* picked=([0-9]+) .*/\\1/'); passed=$(printf '%s' \"$line\" | sed -E 's/.* passed=([0-9]+) .*/\\1/'); [ \"$status\" = 0 ] && [ -n \"$line\" ] && [ \"$picked\" -ge 118 ] && [ \"$picked\" = \"$passed\" ] && printf '%s' \"$line\" | grep -q ' failed=0 skipped=0 refused=0'"
    expect: pass
    timeout: 1800
  launcher:
    run: sh atlas/scripts/launcher-test.sh
    expect: pass
    timeout: 600
  release:
    run: sh atlas/scripts/build-release.sh atlas/.build/release/atlas
    expect: pass
    timeout: 900
  workflows:
    run: bun test tools/scripts/workflows.test.ts --timeout 30000
    expect: pass
    timeout: 600
  guides:
    run: bun test tools/scripts/repository-guide.test.ts --timeout 30000
    expect: pass
    timeout: 300
  layout-doc:
    run: grep -q 'allow_ffi. true' docs/blood-layout.md && grep -q 'commands/run/' docs/blood-layout.md && grep -q 'std.sys.Fs' docs/blood-layout.md && grep -q 'One namespace per package' docs/blood-layout.md && grep -q 'blood test clikit -k clikit:' docs/blood-layout.md && grep -q 'workspace.blood' AGENTS.md
    expect: pass
    timeout: 60
  stale:
    run: "! grep -rnoE 'atlas/package.blood. pins|atlas/package.blood. .toolchain|toolchain. in .atlas/package.blood|in atlas/package.blood|atlas/package.blood pins|package.blood. pins .toolchain' AGENTS.md tools/AGENTS.md .github/AGENTS.md atlas/AGENTS.md atlas/docs/release.md tools/github/blood"
    expect: pass
    timeout: 60
invariants:
  - bun biome check
  - bun run lint:size
budget:
  attempts: 3
---
The Blood ports are flat directories, and each would carry its own copy of the fault, output, command-line shell, `Sys` service and test harness. This task adds the root `workspace.blood` and the shared `clikit` library those pieces move into, following `docs/blood-layout.md`, moves the toolchain pin to the workspace for every reader of it, and makes CI check every member and test clikit. Atlas's sources are not touched here and do not use clikit yet; the follow-up task moves them, in the same pull request.

It replaces `add-the-blood-workspace-and-the-shared-clikit`, whose lock covered `atlas/package.blood`, and `lay-down-the-blood-workspace-and-clikit-with`, whose lock covered every atlas source that the follow-up task moves: `ari verify --base` fails a task when a later commit of its branch changes a file it locked. This contract locks only `packages/**` and the release workflows, which neither task changes.

Verify with `sh clikit/scripts/test.sh`, `sh atlas/scripts/test.sh`, `blood check` and `blood lint` at the repository root, and the `tools/scripts` tests named in the checks. Locally, `BLOOD_TOOLCHAIN=0.0.19` selects the pinned Blood.
