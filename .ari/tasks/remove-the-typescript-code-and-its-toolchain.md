---
title: "Remove the TypeScript code and its toolchain"
pack: "basic"
scope:
  - packages/**
  - tools/**
  - clikit/**
  - atlas/**
  - sisyphus/**
  - hydra/**
  - argus/**
  - ariadne/**
  - docs/**
  - .github/**
  - .sisyphus/config.json
  - .sisyphus/biome.json
  - .argus/config.json
  - .gitignore
  - .gitattributes
  - AGENTS.md
  - README.md
  - SECURITY.md
  - biome.json
  - bun.lock
  - bunfig.toml
  - lefthook.yml
  - package.json
  - package-lock.json
  - package.lock
  - test-setup.ts
  - tsconfig.json
  - workspace.blood
lock:
  - sisyphus/fixtures/**
  - hydra/fixtures/**
  - ariadne/fixtures/**
depends: []
criteria:
  - id: "AC-1"
    text: "No TypeScript source and no configuration of TypeScript, Biome or Bun is tracked outside the fixtures of tests"
    checks: [no-typescript]
  - id: "AC-2"
    text: "The workflows, the git hooks and the root package install, test, release and publish without Bun and Biome"
    checks: [no-bun, tools]
  - id: "AC-3"
    text: "The release plan, the check of the released binaries, the reservation of an npm name, the limit on file sizes and the installation of every packed package are answered by a program or script of this repository with tests, and refuse what the TypeScript scripts refused"
    checks: [tools]
  - id: "AC-4"
    text: "The HTML report of argus shows, filters, sorts, pages and copies the same as before, from plain JavaScript and CSS that need no bundler"
    checks: [viewer, report]
  - id: "AC-5"
    text: "`blood check` and `blood lint` report nothing, and no recording of atlas, sisyphus, hydra or ariadne changes"
    checks: [check, lint]
checks:
  no-typescript:
    run: "test -z \"$(git ls-files '*.ts' '*.tsx' '*tsconfig*.json' '*biome.json' bun.lock bunfig.toml | grep -v /fixtures/)\""
    expect: pass
    timeout: 60
  no-bun:
    run: "! grep -rnE 'setup-bun|biome|bun (run|install|test|check|sis|ari|argus|tools|--filter)' .github tools/github package.json lefthook.yml"
    expect: pass
    timeout: 60
  tools:
    run: sh tools/scripts/test.sh
    expect: pass
    timeout: 1200
  viewer:
    run: sh argus/viewer/test.sh
    expect: pass
    timeout: 600
  report:
    run: "sh argus/scripts/test.sh -k 'report'"
    expect: pass
    timeout: 1200
  check:
    run: "out=$(~/.blood/bin/blood check 2>&1); status=$?; printf '%s\\n' \"$out\" | tail -n 30; [ \"$status\" = 0 ] && printf '%s\\n' \"$out\" | tail -n 1 | grep -qx 'ok: check'"
    expect: pass
    timeout: 1200
  lint:
    run: "out=$(~/.blood/bin/blood lint 2>&1); status=$?; printf '%s\\n' \"$out\" | tail -n 30; [ \"$status\" = 0 ] && printf '%s\\n' \"$out\" | tail -n 1 | grep -qx 'ok: 0 lint findings'"
    expect: pass
    timeout: 1200
invariants: []
budget:
  attempts: 3
---
Every CLI is a native Blood program. What is left in TypeScript is the former shared package, its builder, the scripts that recorded what the TypeScript programs answered, the publishing of TypeScript packages, some tools of the release, and the viewer of the HTML report. The owner wants all of it gone, and Bun, Biome and TypeScript with it. The branch `old/legacy` keeps the repository as it was at 0caa6091; its parent commit still has the TypeScript Ariadne.

- The recordings below `fixtures/typescript` stay: the Blood tests read them.
- `run-entry.js` of ariadne and `service-entry.js` of hydra stay: a process that an older version started still reads them after an update.
- `packages/argus/schema.json` stays, because a config may name that address.
- npm stays: it publishes the packages and installs the released CLIs that this repository uses for itself.
- People may still install the CLIs with Bun, and the documents for them say so.

This lands after the release of ariadne 0.19.0, because it changes the scripts that publish. A reviewer runs the checks, a dry run of the release and opens one HTML report in a browser beside one of argus 0.10.0.
