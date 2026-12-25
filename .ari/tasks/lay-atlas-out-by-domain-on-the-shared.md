---
title: "Lay atlas out by domain on the shared clikit library"
pack: "autonomous"
scope:
  - atlas/**
  - AGENTS.md
  - docs/blood-layout.md
  - .sisyphus/config.json
  - .ari/designs/lay-atlas-out-by-domain-on-the-shared.md
depends: ["add-the-root-blood-workspace-and-the-shared"]
lock:
  - packages/**
  - .github/workflows/release.yml
  - .github/workflows/release-pr.yml
criteria:
  - id: "AC-1"
    text: "Every Blood source of atlas lives under `atlas/src/` in the folders of `docs/blood-layout.md`: `main.blood` at the top, then `cli/`, `commands/` (with `commands/run/` for `atlas run`), `domain/`, `services/`, `platform/` and `testing/`; every file is `snake_case` and in `namespace atlas` alone; `atlas/package.blood` declares `src: \"src\"` and depends on `clikit` through `../clikit` with `allow_ffi: true`; no `.blood` file but `package.blood` is left at the top of `atlas/`"
    checks: [layout, check, lint]
  - id: "AC-2"
    text: "Atlas keeps no copy of what clikit holds: no atlas file defines `Fault`, `Outcome`, `Sys`, the fault or outcome documents and their writers, the help or version documents, the raw-argument scan, the retired-path fault or the usage-error wording, or clikit's generic test helpers; atlas uses them qualified as `clikit.*`, describes itself to the shell through one `clikit.Info` built in `src/cli/spec.blood`, and its own harness (`run_in`, `spawn_atlas`) builds on clikit's"
    checks: [no-copies, check, lint]
  - id: "AC-3"
    text: "Atlas behaves exactly as before: the set of its 118 test names is unchanged and every one passes, none failed, skipped or refused; the launcher test passes; and the release binary stays within its 1.5 MB budget and no more than 0.6% above the flat atlas of the task's base commit, built by the same script on the same machine (785,826 bytes on darwin-arm64 here)"
    checks: [suite, names, launcher, size]
  - id: "AC-4"
    text: "`atlas/scripts/test.sh` runs `blood test atlas`, so the suite is atlas's alone; `atlas/AGENTS.md` lays out the new paths and names what comes from clikit; the root `AGENTS.md` places the Blood tests under `atlas/src/` and stays under 150 lines; `docs/blood-layout.md` describes atlas as built, including where the tests of a whole folder and of one file's areas go"
    checks: [script, guides, docs]
checks:
  layout:
    run: "cd atlas && test -z \"$(find . -maxdepth 1 -type f -name '*.blood' ! -name package.blood)\" && test -f src/main.blood && for d in cli commands commands/run domain services platform testing; do test -d \"src/$d\" || exit 1; done && test -z \"$(find src -name '*.blood' | grep -vE '^src/([a-z][a-z_]*/)*[a-z][a-z_]*[.]blood$')\" && grep -q '^    src: \"src\"$' package.blood && grep -qF 'deps: [Dep { name: \"clikit\", source: .Path { path: \"../clikit\" }, allow_ffi: true }]' package.blood && for f in $(find src -name '*.blood'); do [ \"$(head -n 1 \"$f\")\" = 'namespace atlas' ] && [ \"$(grep -c '^namespace ' \"$f\")\" = 1 ] || { echo \"$f\"; exit 1; }; done"
    expect: pass
    timeout: 60
  no-copies:
    run: "! grep -rnE '^(pub |priv )?((linear )?struct (Fault|Outcome|Info|CommandDoc|OptionDoc|Scan|Ran) |service Sys |layer Sys[. ]|const (USAGE_TAG|USAGE_CODE|STDOUT_FAILED|PRIVATE_MODE)[: ]|fn (usage_error|fault|io_fault|describe_io|pretty|write_stdout|write_stderr|opt_json|str_json|fault_json|report_fault|report_outcome|option_json|command_json|report_version|exit_codes_text|is_passthrough|scan|retired_match|retired_fault|parse_fault|env_with|captured|spawn|doc_of|error_field|str_at|strings_at|mode_bits)[(<])' atlas/src && grep -q 'clikit.Info {' atlas/src/cli/spec.blood && grep -q 'clikit.spawn(' atlas/src/testing/harness_tests.blood && grep -q 'clikit.captured(' atlas/src/testing/harness_tests.blood"
    expect: pass
    timeout: 60
  check:
    run: "out=$(blood check 2>&1); status=$?; printf '%s\\n' \"$out\" | tail -n 30; [ \"$status\" = 0 ] && printf '%s\\n' \"$out\" | tail -n 1 | grep -qx 'ok: check'"
    expect: pass
    timeout: 900
  lint:
    run: "out=$(blood lint 2>&1); status=$?; printf '%s\\n' \"$out\" | tail -n 30; [ \"$status\" = 0 ] && printf '%s\\n' \"$out\" | tail -n 1 | grep -qx 'ok: 0 lint findings'"
    expect: pass
    timeout: 900
  names:
    run: "[ \"$(cat $(find atlas -name '*_tests.blood') | grep -c '^ *test \"')\" = 118 ] && [ \"$(cat $(find atlas -name '*_tests.blood') | grep '^test \"' | LC_ALL=C sort | cksum)\" = '1001453876 8609' ]"
    expect: pass
    timeout: 60
  suite:
    run: "out=$(sh atlas/scripts/test.sh 2>&1); status=$?; printf '%s\\n' \"$out\" | tail -n 40; [ \"$status\" = 0 ] && printf '%s\\n' \"$out\" | grep -Eq '^ok listed=0 picked=118 executed=[0-9]+ passed=118 failed=0 skipped=0 refused=0( cached=[0-9]+)?$'"
    expect: pass
    timeout: 1800
  launcher:
    run: sh atlas/scripts/launcher-test.sh
    expect: pass
    timeout: 600
  size:
    run: "tmp=$(mktemp -d) && trap 'chmod -R u+w \"$tmp\"; rm -rf \"$tmp\"' EXIT && git archive 769753a9e31ea25b06aff6d008161f8bd78f5af6 workspace.blood clikit atlas | tar -x -C \"$tmp\" && sh \"$tmp/atlas/scripts/build-release.sh\" \"$tmp/before\" && sh atlas/scripts/build-release.sh atlas/.build/size/atlas && before=$(wc -c < \"$tmp/before\" | tr -d ' ') && after=$(wc -c < atlas/.build/size/atlas | tr -d ' ') && echo \"$after bytes after the move, $before before, at most 0.6% more\" && [ $((after * 1000)) -le $((before * 1006)) ]"
    expect: pass
    timeout: 1800
  script:
    run: grep -q 'test atlas "$@"$' atlas/scripts/test.sh
    expect: pass
    timeout: 60
  guides:
    run: "bun test tools/scripts/repository-guide.test.ts --timeout 30000 && grep -q 'src/cli/spec.blood' atlas/AGENTS.md && grep -q 'src/commands/run/run.blood' atlas/AGENTS.md && grep -q 'come from `clikit`' atlas/AGENTS.md && ! grep -qE '^[|] `(app|cli|out|fault|sys|run)[.]blood`' atlas/AGENTS.md && grep -qF 'atlas/src/**/*_tests.blood' AGENTS.md && grep -qF 'blood test atlas' AGENTS.md"
    expect: pass
    timeout: 300
  docs:
    run: grep -qF 'cli/cli_tests.blood' docs/blood-layout.md && grep -qF 'commands/run/signal_tests.blood' docs/blood-layout.md
    expect: pass
    timeout: 60
invariants:
  - bun biome check
  - bun run lint:size
budget:
  attempts: 3
---
Atlas's 30 Blood sources sit flat in `atlas/`, and it keeps its own copies of the fault, output, command-line shell, `Sys` service and test harness that `clikit` now holds. This task moves atlas into the `src/` layout of `docs/blood-layout.md` (`cli/`, `commands/` with `commands/run/`, `domain/`, `services/`, `platform/`, `testing/`), deletes the copies, and has atlas use clikit through one `clikit.Info` description, without changing what atlas does: the same 118 test names all pass, and the release binary keeps its size.

`atlas/scripts/test.sh` runs `blood test atlas`, so clikit's own tests stay in `clikit/scripts/test.sh`. The guides and the layout doc follow the new paths.

Verify with `sh atlas/scripts/test.sh`, `sh atlas/scripts/launcher-test.sh`, `sh atlas/scripts/build-release.sh`, and `blood check` and `blood lint` at the repository root. Locally, `BLOOD_TOOLCHAIN=0.0.19` selects the pinned Blood.
