---
title: "Port argus to Blood: extended groups in glob patterns"
pack: "basic"
priority: "high"
labels: ["blood-port","argus"]
scope:
  - argus/**
lock:
  - packages/**
  - clikit/**
  - atlas/**
  - sisyphus/**
  - argus/native/**
  - argus/viewer/**
  - argus/src/domain/syntax/**
depends: [port-argus-to-blood-a-fresh-plan-for]
criteria:
  - id: "AC-1"
    text: "A pattern with !(..), @(..), +(..), ?(..) or *(..) matches the paths that Bun.Glob matches: with alternatives, nested, beside ** and * and in the middle of a segment, within and around {..} and [..], after a leading !, with escapes, and when a group does not end and is plain text"
    checks: [globs, recordings]
  - id: "AC-2"
    text: "Patterns without such a group match as they did, and one matcher decides both"
    checks: [globs, one_matcher]
  - id: "AC-3"
    text: "Extended groups work as in TypeScript wherever a configuration or an option takes a pattern: include, exclude, the include and contextFiles of a question, and --only, in the plan and in its requests"
    checks: [command, recordings]
  - id: "AC-4"
    text: "A pattern does not take exponential time on a path that it nearly matches; a test counts the steps"
    checks: [globs]
  - id: "AC-5"
    text: "Everything ported before still passes"
    checks: [all, blood]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  globs:
    run: "sh argus/scripts/test.sh -k project:"
    expect: pass
    timeout: 900
  command:
    run: "sh argus/scripts/test.sh -k command:"
    expect: pass
    timeout: 1200
  recordings:
    run: "for name in project-globs project-glob-groups run-patterns; do test -s argus/fixtures/typescript/$name.txt || exit 1; done; ! grep -rn 'packages/argus' argus/src --include=*_tests.blood"
    expect: pass
    timeout: 30
  one_matcher:
    run: "test $(grep -rn 'fn glob_matches(' argus/src | wc -l) -eq 1"
    expect: pass
    timeout: 30
  all:
    run: sh argus/scripts/test.sh
    expect: pass
    timeout: 1800
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 3
---
The ported patterns know `*`, `**`, `?`, `[..]`, `{..}` and a leading `!`, but not the extended groups
that `Bun.Glob` reads too. Blood took them for plain text, so a question whose `include` holds
`!(*.test).ts` matched no file and was left out of the plan without a word. The configuration of this
repository has such questions.

A pattern becomes a graph whose nodes lead on to the next part, and a match is a walk over places in the
pattern and in the path that looks at each pair once. `!(X)` followed by the rest of the pattern matches
what `*` and that rest match, unless `X` and that rest match it.
The rules come from comparing with `Bun.Glob` over generated patterns, because nothing describes them.
Repetitions within repetitions around a negated empty text are decided by the order in which Bun tries
things; where such a pattern still differs, `docs/changes-from-ts.md` says so.
