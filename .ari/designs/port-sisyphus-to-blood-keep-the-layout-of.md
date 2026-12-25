# Port sisyphus to Blood: keep the layout of the config file on save

## Problem

Every Blood command that saves `.sisyphus/config.json` (a release records `lastStone`, `roll --pr` records `currentRelease`) re-encodes the document as two-space JSON. The values are right, but inline arrays and objects are spread over several lines. One local release of this repository changes 63 lines of the file where TypeScript changes one, so a release commit hides its one real change in noise, and the next TypeScript release keeps the new layout. The docs call the re-encoding deliberate, yet mention only the indentation, not the inline values.

## Context

- TypeScript: `ConfigManager.write` in `packages/core/src/config-manager.ts` calls `updateJson(existing text, config)` for an existing file and writes `JSON.stringify(config, null, 2)` for a new one. `packages/core/src/util/json-format.ts` holds the function, `packages/core/tests/util/json-format.test.ts` and the layout tests of `packages/core/tests/config-manager.test.ts` its cases. `PackageUpdater.ts` and `release-unit-version.ts` use the same function for manifests.
- Blood: `services/writer.blood` has a tokenizer and two special cases of `updateJson` (`set_version` for a top-level version, `set_member_pins` for existing pins one level down). `services/config.blood` reads the document (`read_file_doc`), applies `ConfigChange`s and writes `json_text`. `std.json.Value` keeps an object's keys in the order written, duplicates included, and a number's exact text; `members` gives the pairs as `JSON.parse` leaves them. `domain/plan_hash.blood` has `js_json_string` and `array_index`.
- A save by Blood changes only the keys a command sets, where TypeScript also writes the defaults that the file lacks. That difference is documented and stays.
- ariadne-s-editjson-and-cli-core: `updateJson` is for plain JSON and keeps inline layouts; it is not ariadne's JSONC editor, so comments stay out of scope.

## Options

1. Port `updateJson` in full as a pure function in `domain/`, and express the config save, the version and the pins through it.
2. Extend the writer's special cases with a third one for `lastStone` and `currentRelease`. Smaller, but `sis init` and every later setting would need a case of their own, and two or three partial copies of one algorithm would have to agree.
3. Keep re-encoding and let the user's formatter fix the file. The release commit is made before any formatter runs.

## Decision

Option 1.

- New `domain/json_update.blood`. `update_json(text, value) -> str fails { std.json.Bad }` parses `text` (refusing invalid JSON), scans its layout and renders `value` into it. The tokenizer moves here from the writer and is the only one. The layout is a tree of spans (`start`, `end`, entries with their own start); it runs beside the parsed `std.json.Value`, whose keys and values have the same order and duplicates, so no key is decoded twice.
- The rules are those of `updateJson`: equal values keep their bytes; the same keys in the same order change in place; otherwise the container is rebuilt from its own leading white space, the separator between its first two entries, its first colon and its trailing white space, a repeated key keeping its first position and its last entry; a new or retyped value is inline when its place was inline, else indented by the file's first indentation (ten characters at most, as `JSON.stringify` cuts it) with the file's line ending.
- Equality and new text follow `JSON.stringify`: strings through `js_json_string`, array-index keys first, numbers in JavaScript's notation (`1.0` equals `1`, `1e21` prints as `1e+21`), so a value is judged changed exactly when TypeScript judges it changed.
- `services/writer.blood`: `set_version` becomes `update_json` of the document with the version set and fails on invalid JSON, which `write_versions` reports as today; `set_member_pins` becomes `update_json` of the document with the existing pins set. It keeps its signature and returns a text that is not JSON unchanged, because it has no pins; `set_version`, which runs on its result, then refuses it.
- `services/config.blood`: the read gives the text beside the document, `save_locked` writes `update_json(text, edited)` for an existing file and `json_text` for a new one, through the same atomic write.
- Tests. `domain/json_update_tests.blood` (`writer:`): every case of `json-format.test.ts`, and a parity test that sends a list of further documents (nested, duplicate and index-like keys, long indents, numbers, escapes, CRLF, retyped values) through the TypeScript function in one `bun` process. `services/config_tests.blood` (`config:`): the layout cases of `config-manager.test.ts`, and the regression over inline arrays with an inline `lastStone`, compared line by line. The one existing `config:` test that asserts the re-encoded text of a one-line file now asserts the one-line layout. A two-CLI roll test compares the changed lines of the config file of both release commits.

## Acceptance criteria

- AC-1: `update_json` equals `updateJson`, with the ported cases and the parity test.
- AC-2: one implementation and one tokenizer behind the version writer and the pins, their tests unchanged.
- AC-3: a config save changes only the lines whose values change.
- AC-4: docs, layout table, file sizes, check and lint.

## Scope

Inside: `sisyphus/**` (`domain/json_update.blood`, `services/writer.blood`, `services/unit_version.blood`, `services/config.blood`, their tests, `AGENTS.md`, `docs/changes-from-ts.md`) and this design. Left alone: `packages/**`, `tools/**` and `atlas/**` (locked), the default file mode of a saved config, and which keys a save writes.

## Risks and open questions

- The function decides equality by building the JavaScript text of both values at every level, so its cost grows with depth times size. Config files and manifests are a few kilobytes.
- JavaScript accepts a lone surrogate escape in a string and Blood strings cannot hold one; such a string is compared after Blood's replacement of it, and is kept as written because both sides come from the same text.
