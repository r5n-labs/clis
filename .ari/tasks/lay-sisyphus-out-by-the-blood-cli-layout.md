---
title: "Lay sisyphus out by the Blood CLI layout standard"
pack: "autonomous"
scope:
  - sisyphus/**
  - .ari/designs/lay-sisyphus-out-by-the-blood-cli-layout.md
lock:
  - packages/**
  - tools/**
  - atlas/**
depends: [port-sisyphus-to-blood-the-version-command]
criteria:
  - id: "AC-1"
    text: "Every Blood source of `sisyphus/` lives under `sisyphus/src/` in the folders of the layout standard (`cli/`, `commands/`, `domain/`, `services/`, `platform/`, `testing/`, with sub-folders where three or more files share a prefix), each `foo_tests.blood` beside `foo.blood`, files named in `snake_case`; `package.blood` declares `src: \"src\"`, and no `.blood` file other than `package.blood` is left at the top of `sisyphus/`"
    checks: [layout, blood]
  - id: "AC-2"
    text: "The change is moves only: every file keeps its content except `package.blood` (the `src` field), `AGENTS.md` (paths and the layout section) and `docs/changes-from-ts.md` if it names a file; the namespace stays `sisyphus`, and git records each source as a rename"
    checks: [layout]
  - id: "AC-3"
    text: "The executable and every test behave as before the move: `blood check` and `blood lint` over `src/` report nothing and the whole suite passes"
    checks: [blood, all]
checks:
  layout:
    run: "cd sisyphus && test -z \"$(find . -maxdepth 1 -type f -name '*.blood' ! -name package.blood)\" && grep -q 'src: \"src\"' package.blood && for d in cli commands domain services platform testing; do test -d src/$d || exit 1; done && test -z \"$(find src -type f -name '*.blood' | grep -v '^src/[a-z_/]*[a-z_]\\.blood$')\""
    expect: pass
    timeout: 60
  blood:
    run: cd sisyphus && ~/.blood/bin/blood check && ~/.blood/bin/blood lint $(find src -name '*.blood') 2>&1 | tail -n 1 | grep -qx 'ok. 0 lint findings'
    expect: pass
    timeout: 1200
  all:
    run: sh sisyphus/scripts/test.sh
    expect: pass
    timeout: 3600
invariants:
  - bun check
  - bun biome check
  - bun run lint:size
budget:
  attempts: 5
---
Restructure the Blood sisyphus to the repository's Blood CLI layout standard (`docs/blood-layout.md` on `feat/blood-layout`, commit e0e4a66a): moves and path fixes only, no behaviour change. The standard's shared `clikit` package and root `workspace.blood` exist on no branch yet, so this task adopts the folder layout and leaves `clikit` for the task that creates it; the toolchain pin stays in `package.blood`. A reviewer verifies it by running the checks and by `git diff -M --stat` showing renames.
