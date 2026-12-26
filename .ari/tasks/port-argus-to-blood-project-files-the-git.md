---
title: "Port argus to Blood: project files, the git snapshot and the diff"
pack: "basic"
priority: "high"
labels: ["blood-port", "argus"]
scope:
  - argus/**
  - docs/blood-layout.md
  - AGENTS.md
lock:
  - packages/**
  - clikit/**
  - atlas/**
  - sisyphus/**
  - argus/native/**
  - argus/src/domain/syntax/**
depends: []
criteria:
  - id: "AC-1"
    text: "A path is included and excluded as Bun.Glob and the TypeScript argus decide it, for the patterns that people write and for random ones, as recorded from TypeScript"
    checks: [project, recordings]
  - id: "AC-2"
    text: "The walk of a project gives the files in the order of TypeScript, never enters an excluded directory or a symbolic link, and names an unreadable directory with its tag, message and hint"
    checks: [project, recordings]
  - id: "AC-3"
    text: "A project file is read and hashed only when it lies inside the project and is no symbolic link, also when a link replaces it after the check; text, mode and hash are those of TypeScript, also for files that are binary, large or not UTF-8"
    checks: [project, recordings]
  - id: "AC-4"
    text: "The git snapshot holds the commit, prefix, tracked modes, changed, untracked and skip-worktree paths and the file mode setting that TypeScript captures, for a project at the root of a repository or below it, and a failure names the git command, its exit code and its error"
    checks: [git, recordings]
  - id: "AC-5"
    text: "Baseline files are read in one git process without a deadlock however many there are, and the change set and each unified diff are the same text as in TypeScript, for additions, deletions, mode changes, sparse checkouts, line endings and names that git quotes"
    checks: [git, recordings]
  - id: "AC-6"
    text: "The reading side of verification gives the captured file hashes, the parsed verdicts and submissions, the empty template and the saved verdict of a review as TypeScript does, and drops a verdict whose evidence changed"
    checks: [verification, recordings]
  - id: "AC-7"
    text: "Everything ported before still passes, and the Blood code passes the type check and lint with no finding"
    checks: [all, blood]
  - id: "AC-8"
    text: "argus/AGENTS.md says how the later slices use these parts, and argus/docs/changes-from-ts.md lists every deliberate difference with its reason"
    checks: [guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  project:
    run: "sh argus/scripts/test.sh -k project:"
    expect: pass
    timeout: 900
  git:
    run: "sh argus/scripts/test.sh -k git:"
    expect: pass
    timeout: 900
  verification:
    run: "sh argus/scripts/test.sh -k verification:"
    expect: pass
    timeout: 900
  recordings:
    run: "for name in project-globs project-files git-snapshots git-changes verifications; do test -s argus/fixtures/typescript/$name.txt || exit 1; done; ! grep -rn 'packages/argus' argus/src --include=*_tests.blood"
    expect: pass
    timeout: 30
  all:
    run: sh argus/scripts/test.sh
    expect: pass
    timeout: 1800
  guides:
    run: "grep -q '## Project files and git' argus/AGENTS.md && grep -q '## Project files and git' argus/docs/changes-from-ts.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
Argus decides what to review from the files of a project and, with `--base`, from what git says changed. This task ports that reading side: glob matching, the walk, reading and hashing single files, the git snapshot, the baseline files, the change set with its diffs, and the parts of `verification/` that only read.

Git runs as a subprocess, as in the TypeScript version. Nothing here writes to the project or its repository. The diff of a changed file is made in a private temporary directory that is always removed.

Out of scope: the language extractors and what needs them (which files a language asks for, parsing of project and baseline files), the source targets themselves, reports, review snapshots on disk and importing verdicts, and the command line.

Verify with `sh argus/scripts/test.sh -k project:`, `-k git:` and `-k verification:`; `sh argus/scripts/record.sh <checkout>` compares with TypeScript again.
