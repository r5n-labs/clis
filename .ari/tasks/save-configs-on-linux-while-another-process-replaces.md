---
title: "Save configs on Linux while another process replaces the file"
pack: "basic"
priority: "high"
scope:
  - packages/core/src/config-manager.ts
  - packages/core/tests/config-manager.test.ts
  - packages/core/tests/fixtures/config-replacer.ts
lock:
  - packages/core/src/util/follow-links.ts
  - packages/core/src/util/file-lock.ts
depends: []
criteria:
  - id: "AC-1"
    text: "`ConfigManager` saves a config while another process keeps replacing the file by rename: 500 saves succeed. On Linux the same test fails on the previous code with `Cannot save config … ENOENT … lstat`, because Bun's `realpathSync` opens the file and then looks up its name again"
    checks: [config]
  - id: "AC-2"
    text: "Saving through a symlink still changes the file the link leads to and keeps every link, for an existing target, a missing target, a chain of links and a linked directory, and a link that cannot be followed is still refused with a `ConfigError`"
    checks: [config]
  - id: "AC-3"
    text: "When a writer of the concurrent-writers test fails, the test shows the writer's exit code together with its stderr"
    checks: [config]
  - id: "AC-4"
    text: "The rest of cli-core is unchanged: its whole test suite passes"
    checks: [core]
checks:
  config:
    run: bun test packages/core/tests/config-manager.test.ts --timeout 60000
    expect: pass
    timeout: 300
  core:
    run: bun test packages/core/tests --timeout 60000
    expect: pass
    timeout: 600
invariants:
  - bun check
  - bun biome check
  - bun run lint:size
budget:
  attempts: 4
---
On Linux, Bun's `realpathSync` opens the path, reads the name of the open file from `/proc/self/fd` and checks that name. When another process replaces the file by rename in between, the kernel reports the old file as deleted and the call throws `ENOENT`, although the path exists the whole time. `ConfigManager.savePath` made that call before it took the lock, so a process that saved a config at the same moment as another one could fail with a `ConfigError` and lose its change. `Linux Tests` failed on it once; on macOS the call does not fail.

This task resolves the save path with `followLinks` alone, which walks the path with `lstat` and `readlink` and never opens the file.

A reviewer verifies it on Linux with `packages/core/tests/config-manager.test.ts` ("saves while another process keeps replacing the file"), which fails on the previous `config-manager.ts` there. macOS passes with both versions, so only a Linux run proves the fix.
