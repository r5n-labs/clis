---
title: "Port sisyphus to Blood: versions, stones, commit analysis and changelog"
pack: "autonomous"
scope:
  - sisyphus/**
  - .ari/designs/port-sisyphus-to-blood-versions-stones-commit-analysis.md
lock:
  - packages/sisyphus/**
  - packages/core/**
depends: [port-sisyphus-to-blood-config-and-workspace-scan]
criteria:
  - id: "AC-1"
    text: "Versions behave as in `packages/sisyphus/src/domain/semver.ts`, `domain/BumpType.ts`, `domain/prerelease-tag.ts` and `services/VersionCalculator.ts`, with every case of `tests/domain/semver.test.ts`, `tests/domain/BumpType.test.ts` and `tests/services/VersionCalculator.test.ts` ported: strict parsing (numeric prerelease identifiers as numbers, values above 2^53-1 refused) and formatting, `requireSemver`'s message and hint, major/minor/patch/dependency increments with prerelease channels (entering, continuing, escalating, switching tags, leaving, graduating, non-canonical prereleases refused with the TypeScript messages), snapshot versions `0.0.0-<tag or nightly>-<14-digit UTC timestamp>` from the substituted clock, a bump that does not move to a later version by semver precedence refused, the prerelease tag rule `^[A-Za-z][0-9A-Za-z]*$` with its hint, and labels `name@old => new <emoji>`"
    checks: [versions]
  - id: "AC-2"
    text: "The package model applies a stone as `Package.applyStone` does (`tests/domain/Package.test.ts` ported): only known selected packages, the highest bump once per package in bump order, a tagged release putting every package on the channel, an untagged release graduating explicitly bumped prerelease packages and, transitively through the sections in `dependents.kinds`, the prerelease dependents connected to them, while other dependents keep their channel"
    checks: [versions]
  - id: "AC-3"
    text: "Stones behave as `domain/Stone.ts` and `services/StoneManager.ts` do, with `tests/domain/Stone.test.ts` and `tests/services/StoneManager.test.ts` ported: validation messages and hints (`Invalid message in stone <id>`, `Invalid <bump> packages in stone <id>`, commits and description), ids `<4-digit sequence>-<8 hex>` from the substituted random source, the stone file written exactly as `JSON.stringify(stone.toJson(), null, 2)` (keys in its order, empty lists and missing fields left out, no final newline), merging (highest bump wins and is reported as a conflict, snapshot plus normal release and disagreeing prerelease tags are errors, empty stones do not constrain the tag, descriptions joined, commits de-duplicated by hash with their package lists unioned), safe ids and archive timestamps (traversal refused before any file is read or deleted), file-name and id mismatch and non-object files refused naming the file, listing without a stones directory creating nothing, deleting a missing stone succeeding, archiving the planned stone into `released/<timestamp>/`, reading an archive against the exact expected ids, and the per-hash union of the packages pending stones already cover"
    checks: [stones]
  - id: "AC-4"
    text: "Commits are read and analysed as in `domain/Commit.ts` and `services/CommitAnalyzer.ts` (`tests/domain/Commit.test.ts` and `tests/services/CommitAnalyzer.test.ts` ported against real Git repositories in temporary directories): conventional subjects with scope, `!` and the known types (others become `other`), breaking footers and breaking notes, each range read with one `git log -z --name-only` call keeping exact paths and bodies, the baseline `lastStone.commit` verified and a missing or empty baseline refused with the TypeScript message and hint while a baseline equal to HEAD gives no commits, commits skipped by author, by `commits.skip.messagePatterns` (case-insensitive JavaScript-style regular expressions through `pkg/regex`, an invalid pattern refused once naming it) and by Sisyphus's own release commits (subject template plus package-list body), affected packages found from the changed paths of the filtered, non-ignored packages minus those pending stones already cover, and groups keyed by type and breaking with their bump, section message and the TypeScript type order"
    checks: [commits]
  - id: "AC-5"
    text: "Changelogs are rendered and written as in `services/ChangelogGenerator.ts` (`tests/services/ChangelogGenerator.test.ts` ported, plus rendering tests for headers, descriptions, commit lists grouped by type, commit bodies and links): one entry per released package (`## <packageHeader>` with `{emoji}`, `{version}` and `{date}` from the substituted clock, a `### 🪨 <message>` section per stone that changes the package directly, its description and its commits filtered to the package, and the dependency section listing the package's own bumped workspace dependencies of the configured kinds) and, with `changelog.root`, a root entry; commit hashes linked to `https://<host>/<owner>/<repo>/<commit|-/commit|commits>/<hash>` when `origin` parses as a GitHub, GitLab or Bitbucket remote (or the configured provider), with one `git remote get-url origin` call per run; an existing title line kept, a CRLF title trimmed, entries newest first unless `changelog.append`, and a rollback that restores every file to its first snapshot or removes the files it created"
    checks: [changelog]
  - id: "AC-6"
    text: "`sisyphus/docs/changes-from-ts.md` lists every deliberate difference this slice makes, `sisyphus/AGENTS.md` lists the new files and test areas (`versions:`, `stones:`, `commits:`, `changelog:`), every file stays under 1000 lines, and `blood check` and `blood lint` report nothing"
    checks: [blood, all]
checks:
  blood:
    run: cd sisyphus && ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 1200
  versions:
    run: "sh sisyphus/scripts/test.sh -k versions:"
    expect: pass
    timeout: 1200
  stones:
    run: "sh sisyphus/scripts/test.sh -k stones:"
    expect: pass
    timeout: 1200
  commits:
    run: "sh sisyphus/scripts/test.sh -k commits:"
    expect: pass
    timeout: 1800
  changelog:
    run: "sh sisyphus/scripts/test.sh -k changelog:"
    expect: pass
    timeout: 1200
  all:
    run: sh sisyphus/scripts/test.sh
    expect: pass
    timeout: 2400
invariants:
  - bun check
  - bun biome check
  - bun run lint:size
budget:
  attempts: 5
---
The second slice of the Blood rewrite of sisyphus: the domain every release step uses. Versions and prerelease channels, stones and their storage, reading and analysing conventional commits, and rendering and writing changelogs. Dependency propagation (`collectDependents`) and the stone data built from commit groups come with the dependency graph in the next slice; commands come with the CLI slice. `packages/sisyphus` is not touched.

Constraints. Keep the TypeScript messages, hints and file formats, because stones, archives and changelogs written by either version must read the same in the other during the transition. Git runs as a real subprocess in temporary repositories in tests; time and randomness come from substituted `std.sys.Clock` and `std.sys.Random`.

A reviewer verifies it by running the checks and comparing the Blood tests with the TypeScript tests named in each criterion.
