---
title: "Retire the TypeScript hydra and release the Blood one"
pack: "basic"
priority: "high"
labels: ["blood-port", "hydra"]
scope:
  - packages/hydra/**
  - hydra/**
  - atlas/AGENTS.md
  - atlas/docs/release.md
  - sisyphus/AGENTS.md
  - .sisyphus/config.json
  - package.json
  - bun.lock
  - tsconfig.json
  - biome.json
  - .gitignore
  - .argus/config.json
  - .github/workflows/ci.yml
  - .github/AGENTS.md
  - tools/scripts/**
  - tools/blood/**
  - tools/builder/**
  - tools/README.md
  - tools/AGENTS.md
  - docs/blood-layout.md
  - README.md
  - SECURITY.md
  - AGENTS.md
lock:
  - packages/argus/**
  - packages/ariadne/**
  - packages/core/**
  - atlas/src/**
  - atlas/npm/**
  - sisyphus/src/**
  - sisyphus/npm/**
  - clikit/**
  - .github/workflows/release.yml
  - .github/workflows/release-pr.yml
criteria:
  - id: "AC-1"
    text: "The next release of @r5n/hydra publishes the launcher and its three platform packages as one release unit that continues from 2.1.4, and every file that records the version is declared"
    checks: [tools, pack, unit]
  - id: "AC-2"
    text: "The TypeScript package is gone with everything that listed it; its README, docs, changelog (byte for byte), logo and schema live in hydra/, and a config that names the old schema address still finds the schema"
    checks: [retired, tools]
  - id: "AC-3"
    text: "A service definition that Hydra 2 wrote still keeps the runners supervised after the package is updated: dist/cli.js starts the native program with the same arguments, streams and environment, passes SIGTERM, SIGINT and SIGHUP on, ends as it ended, and the pid file names the supervisor"
    checks: [upgrade, tools]
  - id: "AC-4"
    text: "hydra doctor and hydra service say that the installed definition is the one of Hydra 2, or that its program is gone, and hydra service install renews it, also while the supervisor that it started runs; a supervisor that a person started is refused as before"
    checks: [service, command]
  - id: "AC-5"
    text: "A new service definition names a path that an update of the package leaves valid, with the reason written down"
    checks: [service, upgrade]
  - id: "AC-6"
    text: "The Blood CLI, its tests and its launcher pass at the released version, and the remaining TypeScript CLIs still build"
    checks: [blood, hydra, launcher, build]
checks:
  tools:
    run: bun test tools --parallel=4 --timeout 60000
    expect: pass
    timeout: 900
  pack:
    run: sh hydra/scripts/pack.sh --dry-run
    expect: pass
    timeout: 900
  unit:
    run: bun sis check --json | jq -e '[.packages[] | select(.name == "@r5n/hydra")] | length == 1'
    expect: pass
    timeout: 120
  retired:
    run: test "$(git ls-files packages/hydra)" = packages/hydra/schema.json && test "$(git hash-object hydra/CHANGELOG.md)" = a0b0190f11d448ff8eebe3306df2fa18412e3a7c && test -f hydra/README.md && test -f hydra/docs/reference.md && test -f hydra/docs/upgrading.md && test -f hydra/assets/logo.svg && test -f hydra/schema.json
    expect: pass
    timeout: 60
  upgrade:
    run: sh hydra/scripts/upgrade-test.sh
    expect: pass
    timeout: 900
  service:
    run: "sh hydra/scripts/test.sh -k service:"
    expect: pass
    timeout: 900
  command:
    run: "sh hydra/scripts/test.sh -k command:"
    expect: pass
    timeout: 1200
  hydra:
    run: sh hydra/scripts/test.sh
    expect: pass
    timeout: 1800
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  launcher:
    run: sh hydra/scripts/launcher-test.sh
    expect: pass
    timeout: 900
  build:
    run: bun run build
    expect: pass
    timeout: 900
invariants:
  - bun check
  - bun biome check
  - bun run lint:size
budget:
  attempts: 3
---
The Blood hydra has every feature of `packages/hydra`, but the TypeScript package still owns the name `@r5n/hydra`. A release unit may not share its name with a workspace package, so retire the TypeScript package and declare the unit, as was done for atlas and sisyphus.

The unit stands at the last released version, 2.1.4, because sisyphus derives the next one from it. Platforms without a binary and plain text output break what 2.x promised, so the commit that retires the package is `feat(hydra)!:` and the next release is 3.0.0.

Hydra is the first of these CLIs that a service manager starts. A launchd or systemd definition that 2.x wrote runs Bun with `<package>/dist/cli.js supervise --home <home>`. If that file went away with the update, the runners would lose their supervisor and nobody would be told. So the launcher package ships a small `dist/cli.js` that starts the native program, and `doctor` and `service` ask for the renewal.

No test may reach the real service managers, the real home, GitHub or Discord. The upgrade test installs the packed tarballs into a temporary prefix and starts exactly the command of a recorded definition.
