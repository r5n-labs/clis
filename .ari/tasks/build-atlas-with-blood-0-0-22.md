---
title: "Build atlas with Blood 0.0.22"
pack: "basic"
priority: "high"
scope:
  - atlas/package.blood
  - atlas/AGENTS.md
  - atlas/docs/release.md
  - AGENTS.md
  - tools/github/blood/install.sh
lock:
  - atlas/*_tests.blood
  - atlas/scripts/**
  - tools/scripts/blood-install.test.ts
  - .github/workflows/**
depends: []
criteria:
  - id: "AC-1"
    text: "`atlas/package.blood` pins `toolchain: \"0.0.22\"`, `tools/github/blood/install.sh` pins the SHA-256 of the three 0.0.22 archives that atlas builds with, and no guide names 0.0.19 any more"
    checks: [pins, install]
  - id: "AC-2"
    text: "Atlas behaves as before with 0.0.22: `blood check` and `blood lint` report nothing, the whole Blood suite and the launcher test pass without a changed test, and the release binary builds within its size budget"
    checks: [source, suite, launcher, binary]
checks:
  pins:
    run: "grep -q 'toolchain: \"0.0.22\"' atlas/package.blood && [ \"$(grep -c '\"0.0.22 ' tools/github/blood/install.sh)\" = 3 ] && ! grep -n '0[.]0[.]19' AGENTS.md atlas/AGENTS.md atlas/docs/release.md atlas/package.blood tools/github/blood/install.sh"
    expect: pass
    timeout: 60
  install:
    run: bun test tools/scripts/blood-install.test.ts --timeout 60000
    expect: pass
    timeout: 300
  source:
    run: "cd atlas && blood check && blood lint"
    expect: pass
    timeout: 600
  suite:
    run: sh atlas/scripts/test.sh
    expect: pass
    timeout: 900
  launcher:
    run: sh atlas/scripts/launcher-test.sh
    expect: pass
    timeout: 600
  binary:
    run: sh atlas/scripts/build-release.sh atlas/.build/release/atlas
    expect: pass
    timeout: 900
invariants:
  - bun check
  - bun biome check
budget:
  attempts: 4
---
Blood 0.0.22 is the newest release; atlas still built with 0.0.19. The release raises the oldest supported checkout pin, makes specialization hashes deterministic and adds Windows archives, which later platforms need.

A reviewer verifies it with CI's `Blood` jobs, which install the pinned archives on macOS arm64, Linux x64 and Linux arm64 and run the same suite, launcher test and release build there.
