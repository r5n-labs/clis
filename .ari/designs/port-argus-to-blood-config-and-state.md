# Port argus to Blood: config and state

## Problem

Argus (packages/argus) is a Bun program: users need Bun, it ships as a 2 MB JavaScript bundle that embeds web-tree-sitter and five grammar WASM files, and it reaches its decision models through `fetch` and Bun's TLS. The repository is moving its CLIs to Blood native binaries (atlas in #209, sisyphus on feat/sisyphus-blood, hydra on feat/hydra-blood), laid out as docs/blood-layout.md describes. Argus has no Blood version yet. Every later slice (the Git snapshot, syntax and indexes, questions and decisions, the model runner, reports, the command shell, packaging) stands on what this first slice provides: where the configuration is and what it means, and the review state on disk (fingerprints, the evaluation cache, its journals, its lock and run report retention). Without it nothing else can be written or tested.

## Context

- docs/blood-layout.md (merged from origin/feat/blood-layout) fixes the shape: `argus/package.blood` with `src: "src"`, `ffi: Ffi {}`, `deps: [clikit]` by path; namespace `argus` in every file; `src/{cli,commands,domain,services,platform,testing}`; tests beside their file as `*_tests.blood` with area-prefixed names; `scripts/test.sh` building `.build/argus` and running `blood test argus` with `ARGUS_BIN`; the toolchain pin only in `workspace.blood`. The shared `clikit` package supplies `Fault` (`_tag`, message, hint, exit code, causes), `Outcome`, the JSON and text writers and the `Sys` platform service; argus uses it rather than its own copies.
- The specification is the TypeScript code and its tests: packages/argus/src/config/{loader,validation,ConfigEditor,types}.ts, presets/*, providers/models.ts, composition/scan-profile.ts, providers/systemone/schemas.ts (`parseAnswer`), storage/{fingerprints,EvaluationStore,RunReports,compact-json}.ts and constants.ts. packages/argus/tests/storage/encoding.test.ts, services/cache-lock.test.ts and commands/config.test.ts pin the behaviour; each Blood test names the case it ports.
- packages/argus stays the released Argus until the Blood one ships and is locked for this task, as is packages/core.
- Compatibility that matters: the evaluation cache is keyed by SHA-256 fingerprints of canonical JSON. A user who switches from the TypeScript Argus to the Blood one keeps every paid-for answer only if the fingerprints are byte-identical. The cache lock must exclude a TypeScript run on the same state directory, so its file protocol must be shared.
- The sisyphus port (origin/feat/sisyphus-blood, sisyphus/AGENTS.md and docs/changes-from-ts.md) settled that `std.json.Value` keeps member order and number text, that JavaScript string sorting needs UTF-16 order, and that `std.sys.Process.kill(pid, 0)` and `std.sys.Env.hostname()` give liveness and host names without FFI of our own.
- Knowledge consulted:
  - spend-agents-last-run-bun-check: run the checks and the tests on the changed code first; review agents come last.

## Options

1. Port the state with new formats: a flock-based cache lock and Blood's own JSON encoding for fingerprints. Cost: every existing cache entry becomes unreachable (each answer costs a model call), and a TypeScript and a Blood run on one state directory could interleave writes to one evaluation file.
2. Keep the TypeScript formats: canonical JSON identical to `JSON.stringify` with sorted keys for fingerprints, the `run.lock` owner document with its stale-owner and reclaim-file protocol, the journal layout and the file modes. Cost: a JavaScript-compatible encoder (UTF-16 key order, `JSON.stringify` string escapes and number spelling) and the intricate reclaim protocol in a new language.
3. Keep the configuration as a typed struct and write it back from the struct. Cost: the document's key order, `$schema` and unknown-to-the-struct spelling would be rewritten on every edit, and `set` would normalise questions that ConfigEditor.ts leaves as written.
4. Keep the configuration as a `std.json.Value` document beside the typed view parsed from it, and change it key by key, as ConfigEditor.ts does with its `{ ...document }` spreads.

## Decision

Options 2 and 4.

- Review notes adopted at the design stage:
  - Question edits write the normalised questions, as ConfigEditor.ts does: `{ ...document, questions }` with every group present, defaults filled in, version-1 texts upgraded and review queues added; only `set` leaves the questions as written, and top-level keys keep their order.
  - A lock is stale only when `kill(pid, 0)` fails with `ESRCH`; `EPERM` and every other error count as alive, and a pid that is not a positive safe integer is never stale. A `state:` test pins it.
  - Objects follow JavaScript's member order: canonical array-index keys (`"0"`, `"1"`, ... below 2^32 - 1) first in ascending order, then the others in insertion order. That is the order of criteria, of saved documents and of compact output.
  - Every number goes through f64 before it is written, as `JSON.parse` then `JSON.stringify` does: `1.0` is written `1`, `-0` is written `0`, integers past 2^53 round to the nearest double. Blood strings are valid UTF-8, so the lone surrogates `JSON.stringify` writes as `\udxxx` cannot occur; an escaped lone surrogate in a document is refused at parse time, recorded in changes-from-ts.md.
  - A save whose target disappears after loading fails `Cannot save configuration: <path>` with the hint `Check file and directory permissions` instead of the TypeScript raw ENOENT, recorded in changes-from-ts.md.
  - Signals: the model runner slice settles signal release before a Blood `run` ships, because a host name that changes between runs (containers) would leave a lock that stale replacement cannot judge.
- `domain/jsjson.blood` holds the JavaScript-compatible JSON: `JSON.stringify` string escapes (`\"`, `\\`, `\b`, `\f`, `\n`, `\r`, `\t`, other control characters as `\u00xx`, everything else raw), numbers spelled as JavaScript spells them (integers plainly, other finite numbers in the shortest form that reads back the same, `1e21` and beyond with an exponent), compact and two-space pretty encoders, and key comparison in UTF-16 order. A number too large for a double reads as JavaScript's `Infinity` or `-Infinity`: `String` spells it so in validation messages, and the encoders and the fingerprint write it `null`, as `JSON.stringify` does. Parsing a document folds duplicate keys as `JSON.parse` does (the last value, at the first position).
- `domain/fingerprint.blood` streams the canonical encoding (sorted keys at every level) into one or two `std.crypto.Sha256` states through a buffer flushed at 64 KiB, so a context identity serialises the context once and gives both the context id and the input hash `{"input":<context>,"root":<root>,"target":<id>}`. `question_fingerprint` is `questionFingerprint`: the context version, the canonical model id, the endpoint only when one is set and not empty, the type, instructions, criteria and context. The tests pin the TypeScript digests.
- Validation walks a `std.json.Value` with the rules and messages of validation.ts. `labelled` becomes a function that prefixes a failure's message; the TypeScript `Exit` chain (`questions.methods[0]: criteria: Expected a non-empty string`) is reproduced by prefixing at each level. The result is `Config` with `Question` records; criteria keep their document order, which is what the TypeScript object order is for the string keys argus accepts.
- Presets are embedded as JSON text in `domain/presets.blood` (the same bytes as packages/argus/src/presets/*.json), parsed with the same validator. The version-1 upgrade and review-queue defaults compare by value, as `isDeepStrictEqual` does (object member order ignored).
- `services/config_store.blood` finds, loads and edits the configuration. An edit builds the next document from the raw one, validates it, checks that the root is an existing directory, re-reads the file and refuses when its text changed, then writes `realpath(path)` atomically (temporary sibling, the old mode, rename), so a symbolic link stays a link. Configuration errors are `Fault`s with the TypeScript messages, hints and causes.
- `domain/models.blood` resolves models as models.ts does; `domain/answer.blood` validates an answer as `parseAnswer` does (tolerances 0.001 and 0.015).
- `services/state_files.blood` writes pretty or compact JSON, each with a final newline as `writeJson` and `writeCompactJson` write it, atomically with mode 0600 and creates directories with mode 0700. `services/evaluations.blood` is the evaluation cache: paths, validation, journalled batches, recovery and restoration, with the TypeScript messages. `services/cache_lock.blood` is the `run.lock` protocol: exclusive create of the owner document (`pid`, `host`, `started`, `token` as a random UUID), staleness only for this host and a dead pid, the reclaim file guard up to depth two, the in-place overwrite padded with spaces, the stderr notice and the refusals with their hints. Releasing compares the file with the owner text before removing it.
- `services/run_reports.blood` names, writes and prunes run reports.
- `main.blood` calls `exec` with the arguments (`std.os.args` needs `std.sys.Env`); it provides no live service yet, because `exec` needs none until the command-shell slice. `exec` in this slice answers `--version` with `argus <version>` and refuses everything else with exit 2; the command-shell slice replaces it.
- The Blood version is 0.8.0, the next minor of the released 0.7 line (a breaking release for a 0.x package): it drops the Bun requirement and replaces `fetch` with `curl`, which later slices bring.
- Not ported here: the SIGINT and SIGTERM handlers that release the lock. A run ended by a signal leaves `run.lock` behind, and the next run replaces it as stale (same host, dead pid), which the TypeScript protocol already does for a killed run. The model runner slice decides whether to watch signals while it waits on `curl`; changes-from-ts.md records the difference.

## Acceptance criteria

- AC-1: `argus/` is a Blood package per docs/blood-layout.md (manifest fields, workspace member, namespace, files under 1000 lines, check and lint clean through `scripts/check.sh`, `scripts/test.sh` with `ARGUS_BIN`, `.gitignore`), and packages/argus and packages/core are untouched.
- AC-2: the configuration is discovered upwards or taken from a path, read, validated and its root resolved with the TypeScript failures and hints.
- AC-3: a document is validated with the rules, defaults and labelled messages of validation.ts, including the model's choice limit.
- AC-4: models resolve to the TypeScript providers, canonical ids, limits, variable names and default URL.
- AC-5: the presets, `all`, unknown-preset hints, default configurations, version-1 upgrades and review-queue defaults match the TypeScript ones.
- AC-6: configuration edits (presets, questions, settings) validate first, refuse a changed file, and save atomically through links keeping mode and key order.
- AC-7: fingerprints and context identities equal the TypeScript digests, hashed in bounded chunks.
- AC-8: state files, evaluation paths, validation, journals and recovery follow EvaluationStore.ts with its messages and modes.
- AC-9: the cache lock is the TypeScript `run.lock` protocol with stale-owner replacement through reclaim files and the TypeScript refusals.
- AC-10: run reports are named, written compactly and pruned to `keepRunReports`.
- AC-11: argus/AGENTS.md and argus/docs/changes-from-ts.md document the workflow, the differences and the Blood gaps.

## Scope

Inside the contract's scope (`argus/**`, `workspace.blood`, this design):

- `workspace.blood`: add `argus` to `members`.
- `argus/package.blood`, `argus/.gitignore`, `argus/AGENTS.md`, `argus/docs/changes-from-ts.md`, `argus/scripts/check.sh`, `argus/scripts/test.sh`.
- `argus/src/main.blood`, `argus/src/cli/exec.blood`, `argus/src/cli/version.blood`.
- `argus/src/domain/`: `jsjson.blood`, `fingerprint.blood`, `validation.blood`, `config.blood` (the typed view), `models.blood`, `presets.blood`, `answer.blood`.
- `argus/src/services/`: `config_store.blood`, `state_files.blood`, `evaluations.blood`, `cache_lock.blood`, `run_reports.blood`.
- `argus/src/harness_tests.blood` (flat in `src/` while it is the only harness file, as docs/blood-layout.md says), `argus/README.md`, and `*_tests.blood` beside each file, named `config:` or `state:`; tests use `std.r#test.TempDir`, fixed environments and fixed clocks, never the real home.

Left alone: packages/argus, packages/core, atlas, sisyphus, hydra, clikit (used, not changed), CI and packaging (later tasks), every command but `--version`.

## Risks and open questions

- Prerequisite: `workspace.blood` and `clikit/` come from origin/feat/blood-layout and are not on the branch yet (only docs/blood-layout.md is). Implementation waits for them instead of creating a workspace or copying atlas's fault and output types. If clikit's names differ from those assumed here, the code follows clikit; the behaviour in the criteria does not change.
- Shortest round-trip number spelling: if std has no shortest f64 formatter, `jsjson` searches precisions 1 to 17 for the first spelling that reads back the same value, which gives JavaScript's digits; the tests pin integers, `-2.5`, `0.1`, `1e21` and `5e-7`.
- The TypeScript `labelled` keeps only the innermost `_tag`; the Blood messages are pinned by tests, the tags are not part of this slice's surface.
- `realpath` of a dangling link: the TypeScript save fails when the link's target is missing; so does the Blood one, with the TypeScript message.
- Blood's JSON parser reports a position where JavaScript reports a `SyntaxError`; only the cause text differs, recorded in changes-from-ts.md.
- Grammar support (the syntax slice) depends on Blood gaps found while planning: pkg/tree_sitter loads only `.bstb` v2 tables and ships no extractor, and its external scanners are a closed enum with JavaScript only, so TypeScript, TSX and GDScript cannot be parsed yet. This slice records them; it does not depend on them.
