---
title: "Let the suite of the Blood sisyphus grow past 500 tests"
pack: "basic"
scope:
  - sisyphus/scripts/test.sh
  - docs/blood-layout.md
lock:
  - packages/**
  - sisyphus/src/**
  - sisyphus/fixtures/**
depends: [let-the-tests-of-the-blood-sisyphus-stand]
criteria:
  - id: "AC-1"
    text: "`sh sisyphus/scripts/test.sh` runs the whole suite, which has more than 500 tests, without a setting in the environment"
    checks: [count, suite]
  - id: "AC-2"
    text: "The layout guide says why the script passes `--all-reaching`"
    checks: [docs]
checks:
  count:
    run: "n=$(grep -rhE '^test \"' sisyphus/src | wc -l); echo \"$n tests\"; [ \"$n\" -gt 500 ]"
    expect: pass
    timeout: 60
  suite:
    run: "env -u BLOOD_TEST_ALL_REACHING sh sisyphus/scripts/test.sh"
    expect: pass
    timeout: 3600
  docs:
    run: "grep -q -- '--all-reaching' docs/blood-layout.md"
    expect: pass
    timeout: 60
budget:
  attempts: 3
---
`blood test` refuses a selection of more than 500 tests unless it gets `--all-reaching`, so with 512 tests the script exits 2 before it runs any. The flag lifts only that limit: the same tests are picked, and a `-k` filter still narrows them.
