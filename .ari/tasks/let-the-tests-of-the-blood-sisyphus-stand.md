---
title: "Let the tests of the Blood sisyphus stand on their own"
pack: "basic"
scope:
  - sisyphus/src/**
  - sisyphus/fixtures/**
  - sisyphus/scripts/record.sh
  - sisyphus/scripts/reference.ts
  - sisyphus/AGENTS.md
  - sisyphus/docs/**
  - tools/scripts/**
  - tools/AGENTS.md
  - docs/blood-layout.md
  - AGENTS.md
lock:
  - packages/**
  - atlas/**
  - clikit/**
  - tools/blood/**
  - sisyphus/npm/**
  - sisyphus/release.conf
  - sisyphus/scripts/build-release.sh
  - sisyphus/scripts/launcher-test.sh
  - sisyphus/scripts/pack.sh
depends: [port-the-interactive-mode-of-sisyphus-with-prompts]
criteria:
  - id: "AC-1"
    text: "The scripts inside the GitHub and GitLab workflows that `sis init --ci` writes are tested in Blood as `packages/sisyphus/tests/ci` tests them: each `ci:` test reads the file the command wrote and runs the script in it"
    checks: [templates]
  - id: "AC-2"
    text: "The cases that read this repository's own `release.yml` are Bun tests in `tools/scripts`, unless a test there covers them already"
    checks: [tools]
  - id: "AC-3"
    text: "Nothing in `sisyphus/src` runs or imports TypeScript code of this checkout: the only mention of `packages/sisyphus` is the value of `SCHEMA_URL`"
    checks: [standalone]
  - id: "AC-4"
    text: "Every former comparison with the TypeScript CLI compares with a recording in `sisyphus/fixtures/typescript`, which `sisyphus/scripts/record.sh` writes from the TypeScript code only, after both agree; paths, times, versions and hashes are normalised in one place, and no recording holds a local path or host name"
    checks: [recordings, sisyphus]
  - id: "AC-5"
    text: "The suite has no fewer tests than before (486) and passes; `blood check` and `blood lint` report nothing; every `.blood` file stays under 1000 lines; the guide says how a recording is made and changed"
    checks: [count, sisyphus, check, lint, docs]
checks:
  templates:
    run: "sh sisyphus/scripts/test.sh -k 'ci:'"
    expect: pass
    timeout: 1800
  tools:
    run: bun test tools/scripts --parallel --timeout 60000
    expect: pass
    timeout: 900
  standalone:
    run: "found=$(grep -rnE 'packages/(sisyphus|core)|tools/scripts|cli-core/' sisyphus/src | grep -v 'pub const SCHEMA_URL' | grep -vE '^[^:]+:[0-9]+: *///'); printf '%s\\n' \"$found\"; [ -z \"$found\" ]"
    expect: pass
    timeout: 60
  recordings:
    run: "[ -n \"$(ls sisyphus/fixtures/typescript)\" ] && ! grep -rnE '/(Users|private|home|tmp)/|/var/folders' sisyphus/fixtures && ! grep -rnF \"$(hostname)\" sisyphus/fixtures && ! find sisyphus/fixtures -type f -exec wc -l {} + | awk '$2 != \"total\" && $1 >= 1000 { print; found = 1 } END { exit !found }'"
    expect: pass
    timeout: 60
  count:
    run: "n=$(grep -rhE '^test \"' sisyphus/src | wc -l); echo \"$n tests\"; [ \"$n\" -ge 486 ]"
    expect: pass
    timeout: 60
  sisyphus:
    run: sh sisyphus/scripts/test.sh
    expect: pass
    timeout: 3600
  docs:
    run: "grep -q 'record.sh' sisyphus/AGENTS.md && grep -q 'fixtures/typescript' sisyphus/AGENTS.md && ! grep -n 'are not ported' sisyphus/AGENTS.md && ! find sisyphus/src -name '*.blood' -exec wc -l {} + | awk '$2 != \"total\" && $1 >= 1000 { print; found = 1 } END { exit !found }'"
    expect: pass
    timeout: 60
  check:
    run: "out=$(~/.blood/bin/blood check 2>&1); status=$?; printf '%s\\n' \"$out\" | tail -n 30; [ \"$status\" = 0 ] && printf '%s\\n' \"$out\" | tail -n 1 | grep -qx 'ok: check'"
    expect: pass
    timeout: 1200
  lint:
    run: "out=$(~/.blood/bin/blood lint 2>&1); status=$?; printf '%s\\n' \"$out\" | tail -n 30; [ \"$status\" = 0 ] && printf '%s\\n' \"$out\" | tail -n 1 | grep -qx 'ok: 0 lint findings'"
    expect: pass
    timeout: 1200
invariants:
  - "bun check"
  - "bun biome check"
  - "bun run lint:size"
budget:
  attempts: 3
---
The Blood tests of sisyphus run the TypeScript CLI beside the Blood one, so `packages/sisyphus` cannot be deleted without losing them. This task removes that dependency and keeps what the comparisons prove. It does not delete the package.

- A test that compared both CLIs keeps its scenario and compares with a recording. When `SIS_REFERENCE` names a reference command, the same test runs it beside the Blood binary, asserts that both agree, and writes what the reference gave. So a recording comes from TypeScript alone, from the same fixture, and starts from agreement.
- `sisyphus/scripts/reference.ts` is the only file that imports TypeScript modules of sisyphus, from the checkout it is given. After the package is gone it still works with an older checkout.
- What varies between runs is normalised by one function on both sides of a comparison. Where a hash is the point of a test, the inputs are fixed and the hash is compared as it is.
- Locks and ledgers are recorded as the files the TypeScript code writes. Blood must read, refuse or recover them, and must write the same shape.

To review: move `packages/sisyphus` and `packages/core` out of a copy of the checkout and run `sh sisyphus/scripts/test.sh` there.
