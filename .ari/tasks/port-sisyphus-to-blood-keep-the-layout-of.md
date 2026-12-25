---
title: "Port sisyphus to Blood: keep the layout of the config file on save"
pack: "autonomous"
scope:
  - sisyphus/**
  - .ari/designs/port-sisyphus-to-blood-keep-the-layout-of.md
lock:
  - packages/**
  - tools/**
  - atlas/**
depends: [port-sisyphus-to-blood-expand-a-release-unit]
criteria:
  - id: "AC-1"
    text: "`update_json` in its own file is cli-core's `updateJson` for any change of a JSON document: changed, added and removed keys at every depth, arrays, empty containers, inline and multi-line values, tabs, CRLF and duplicate keys give the text TypeScript gives, invalid source JSON is refused, every case of `packages/core/tests/util/json-format.test.ts` is a Blood test, and a parity test compares more cases with the TypeScript function itself"
    checks: [writer, all]
  - id: "AC-2"
    text: "The version writer and the member pins of release units go through `update_json`, the package has one JSON tokenizer, and the existing `writer:` and `units:` tests pass unchanged"
    checks: [writer, units, all]
  - id: "AC-3"
    text: "Saving `.sisyphus/config.json` changes only the lines whose values change, keeping inline arrays, an inline `lastStone`, tabs, CRLF, escapes and number spelling as cli-core's `ConfigManager` does; a test over a config with inline arrays and an inline `lastStone` fails on ff6b8f43; an invalid file is refused and left as it is"
    checks: [config, all]
  - id: "AC-4"
    text: "`sisyphus/docs/changes-from-ts.md` no longer says that a save re-encodes the file or that the writer ports two cases, and lists what still differs; `sisyphus/AGENTS.md` lists the new file; every file stays under 1000 lines, and `blood check` and `blood lint` over `src/` report nothing"
    checks: [blood, all]
checks:
  blood:
    run: cd sisyphus && ~/.blood/bin/blood check && ~/.blood/bin/blood lint $(find src -type f -name '*.blood') 2>&1 | tail -n 1 | grep -qx 'ok. 0 lint findings'
    expect: pass
    timeout: 1200
  config:
    run: "sh sisyphus/scripts/test.sh -k 'config:'"
    expect: pass
    timeout: 3000
  writer:
    run: "sh sisyphus/scripts/test.sh -k 'writer:'"
    expect: pass
    timeout: 3000
  units:
    run: "sh sisyphus/scripts/test.sh -k 'units:'"
    expect: pass
    timeout: 3000
  all:
    run: sh sisyphus/scripts/test.sh
    expect: pass
    timeout: 3600
invariants:
  - bun check
  - bun biome check
  - bun run lint:size
budget:
  attempts: 5
---
A release by the Blood sisyphus rewrites the whole `.sisyphus/config.json`: in this repository TypeScript changes one line of it and Blood 63, because the save re-encodes the document. This task ports cli-core's `updateJson` in full and saves the config through it. `packages/`, `tools` and `atlas` are not touched.

Constraints. No network. A reviewer verifies it by running the checks.
