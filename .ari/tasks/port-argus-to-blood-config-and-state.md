---
title: "Port argus to Blood: config and state"
pack: "autonomous"
priority: "high"
labels: ["blood-port", "argus"]
scope:
  - argus/**
  - workspace.blood
  - .ari/designs/port-argus-to-blood-config-and-state.md
lock:
  - packages/argus/**
  - packages/core/**
depends: []
criteria:
  - id: "AC-1"
    text: "A Blood package lives at the repository root in `argus/`, laid out as docs/blood-layout.md says: `argus/package.blood` declares `name: \"argus\"`, `entry: \"argus.main\"`, `src: \"src\"`, `ffi: Ffi {}` and the workspace dependency on `clikit` by path, and `workspace.blood` lists `argus` in `members`; every file under `argus/src/` uses namespace `argus` and stays under 1000 lines; `argus/scripts/check.sh` runs `blood check` and `blood lint` over the package and fails on any finding in argus's own files; `argus/scripts/test.sh` builds `argus/.build/argus` and runs `blood test argus` with `ARGUS_BIN` naming that binary, passing its own arguments on (such as `-k config:`); `argus/.gitignore` ignores `.blood/` and `.build/`; `packages/argus` and `packages/core` stay byte for byte"
    checks: [blood, all]
  - id: "AC-2"
    text: "The configuration is found and loaded as packages/argus/src/config/loader.ts does: without a path, the nearest `.argus/config.json` in the working directory or an ancestor, or a failure `No Argus config found` with the hint `Run 'argus init' or pass --config <path>`; a file that cannot be read or is not JSON fails `Cannot read valid JSON from <path>`; a document that fails validation fails `Invalid Argus config: <path>` with the hint `Fix the field named below` and the validation message as its cause; the project root resolves against the directory of the config file, through symbolic links, and fails `Project root does not exist: <path>` or `Project root is not a directory: <path>` with the hint `Set root in the config to an existing directory, relative to the config file`; the state directory is the directory of the config file"
    checks: [config]
  - id: "AC-3"
    text: "A configuration document is validated with the rules and messages of packages/argus/src/config/validation.ts: closed keys (`Unknown config field: <key>`, `config.<key> cannot be null`, the same for `questions` and each question), `version` 1, the defaults (`model` `jev-1.13.0`, the shipped include and exclude globs of scan-profile.ts, `maxQuestions` 32, `maxRequestBytes` 100000, `keepRunReports` 20 within 1 to 1000, `keepRequestPayloads` false), each setting's failure prefixed with its name, the seven question groups, and each question's rules (`type` `choice`, non-empty `id` and `instructions`, at least two criteria, `context` one of target, class, references or file with default class, `contextFiles`, `include` default `**`, `hasComments`, `flag` choices that exist, `minConfidence` and `minConcernProbability` probabilities, `reviewQueues` naming existing choices and the queues findings, context or documentation), failures labelled with their path such as `questions.methods[0]: criteria: Expected a non-empty string`, duplicate question IDs refused per group, and a question with more choices than its model allows refused"
    checks: [config]
  - id: "AC-4"
    text: "Review models resolve as packages/argus/src/providers/models.ts resolves them: `clef` and `clef-flash`, with or without the `@cf/cloudflare/` prefix, are one Cloudflare model each with the canonical id `@cf/cloudflare/<name>`, the limits of 64 questions, 255 choices and 13 MiB per request and the `CLEF_API_*` or `CLEF_FLASH_API_*` variables; any other `@cf/` model fails `Unsupported Cloudflare review model: <model>` with the hint `Choose clef or clef-flash`; every other name is a TypeSafe model without limits, with the `TYPESAFE_API_*` variables and the default URL `https://api.typesafe.ai/v1/systemone`"
    checks: [config]
  - id: "AC-5"
    text: "The bundled presets carry the question JSON of packages/argus/src/presets byte for byte in meaning: the eight preset names and their groups, `all`, an unknown name failing `Unknown preset: <name>` with the TypeScript hints (the replaced `comments` and `tests` presets name their four focused successors), the default configuration of `argus init` for `naming` and `all`, the upgrade of an unmodified version-1 naming, architecture, translations or comments question to the current text, and the review queues a bundled question receives when it names none"
    checks: [config]
  - id: "AC-6"
    text: "Configuration edits follow packages/argus/src/config/ConfigEditor.ts: adding presets is idempotent and refuses a customised question of the same id (`Preset conflicts with customised question '<id>' in <group>`) leaving the file unchanged; questions are added (refusing an existing id), patched (a `null` `minConcernProbability` removes it), replaced and removed (`No question '<id>' in <group>`); a setting is set; every change is validated first (`Invalid configuration change` with the hint `Check the field types named below`, and a root that must be an existing directory); a file that changed since it was read is refused with `Configuration changed while editing`; the save writes two-space JSON and a newline atomically to the file a symbolic link names, keeping its mode, the link and the document's key order"
    checks: [config]
  - id: "AC-7"
    text: "Fingerprints equal the TypeScript ones byte for byte: the canonical JSON of storage/fingerprints.ts (object keys in JavaScript sort order, strings, numbers and literals as `JSON.stringify` writes them) is hashed with SHA-256 in chunks of at most 64 KiB plus one value, and the tests pin the digests of packages/argus/tests/storage/encoding.test.ts (`69ba39e9…`, `44973726…`, and a context identity whose context id and input hash are `e423193b…` and `ad0e9412…`); a question fingerprint covers version, canonical model id, the endpoint only when one is set, type, instructions, criteria and context"
    checks: [state]
  - id: "AC-8"
    text: "State files are written as storage/EvaluationStore.ts writes them: pretty JSON (two spaces and a newline) or compact JSON equal to `JSON.stringify`, written atomically with mode 0600 in directories created with mode 0700; evaluations live at `cache/evaluations/<inputHash>/<questionHash>.json`, a fingerprint that is not 64 lower-case hex characters fails `Invalid cache fingerprint`, an entry that fails validation or names other fingerprints fails `Invalid evaluation cache: <path>` with the hint `Restore or remove the damaged entry before continuing`, an answer is validated as packages/argus/src/providers/systemone/schemas.ts validates it, a batch is journalled in `pending/<uuid>.json` before its entries are written and the journal is removed after, journals are read in name order, a damaged journal fails `Invalid evaluation journal: <path>`, a journal that disappears while it is read is skipped, and recovery makes journalled answers visible before they are restored"
    checks: [state]
  - id: "AC-9"
    text: "The cache lock is the TypeScript `run.lock` protocol, so the TypeScript and Blood versions exclude each other: the owner document `{ pid, host, started, token }` is created exclusively with mode 0600; a lock is stale only when its host is this host and its pid is not alive; a stale lock is replaced through `run.lock.reclaim`, at most two levels deep, overwritten in place padded with spaces, and reported on stderr as `Removed stale Argus cache lock left by a terminated process: <path>` (or `reclaim file`); a live lock fails `Argus cache is locked: <path>` with the TypeScript hint for a kept lock or for a reclaim in progress; a lock that cannot be created fails `Cannot create Argus cache lock: <path>` and one that cannot be opened for replacing fails `_tag` `CacheLockReplaceFailed`; taking the lock restores pending journals, and releasing removes the lock only while this owner holds it"
    checks: [state]
  - id: "AC-10"
    text: "Run reports are named from the ISO time with `:` replaced by `-` under `<state>/reports/`, written as compact JSON, and saving one keeps the newest `keepRunReports` reports, removing older ones whose names match the report pattern and listing each removal that fails"
    checks: [state]
  - id: "AC-11"
    text: "`argus/AGENTS.md` documents the Blood workflow, the layout, the test areas and that packages/argus stays the released Argus; `argus/docs/changes-from-ts.md` lists every deliberate difference of this slice with its reason; the Blood gaps met (grammar tables and external scanners for pkg/tree_sitter) are recorded there"
    checks: [all]
checks:
  blood:
    run: sh argus/scripts/check.sh
    expect: pass
    timeout: 1800
  config:
    run: "sh argus/scripts/test.sh -k config:"
    expect: pass
    timeout: 1800
  state:
    run: "sh argus/scripts/test.sh -k state:"
    expect: pass
    timeout: 1800
  all:
    run: sh argus/scripts/test.sh
    expect: pass
    timeout: 3000
invariants:
  - bun check
  - bun biome check
  - bun run lint:size
budget:
  attempts: 5
---
The first slice of the Blood rewrite of argus (packages/argus): the package itself, the configuration (discovery, loading, validation, presets, model resolution and edits) and the review state that every later slice stands on (fingerprints, state files, the evaluation cache with its journals, the cache lock and run report retention). The entry point answers only `--version` until the command-shell slice. Request receipts move with the model runner slice, which owns the response schema.

Constraints. No network; tests use temporary directories and fixed environments, never the real home or configuration. `packages/argus` and `packages/core` are not touched. A reviewer verifies it by running the checks and comparing the pinned digests and messages with the TypeScript tests.
