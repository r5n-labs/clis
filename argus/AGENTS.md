# Argus (Blood) - Agent Guidelines

Argus written in Blood: one package, namespace `argus`, built to one native executable. It replaces [`packages/argus`](../packages/argus/AGENTS.md) once it ships; until then the TypeScript package stays the released Argus and is not changed for the port. The root [AGENTS.md](../AGENTS.md) and [docs/blood-layout.md](../docs/blood-layout.md) still apply; this guide covers what is particular to Argus. Every deliberate difference from the TypeScript Argus is listed in [docs/changes-from-ts.md](docs/changes-from-ts.md), and a difference that is not listed there is a bug.

## Toolchain

| Task | Command |
|------|---------|
| Type check and lint (must report no findings) | `sh argus/scripts/check.sh` |
| Run every test | `sh argus/scripts/test.sh` |
| Run one area | `sh argus/scripts/test.sh -k state:` |

- The workspace pins the toolchain in `workspace.blood`; `package.blood` pins none and depends on `clikit` by path.
- `scripts/test.sh` builds `.build/argus` and runs the tests with `ARGUS_BIN` naming it, so always run tests through the script. Set `BLOOD` to use another compiler path.
- `.blood/` and `.build/` are ignored. `blood test` exits 2 when `-k` matches nothing.

## Layout

| Path | Holds |
|------|-------|
| `src/main.blood`, `src/cli/` | the entry point, the version and the command line |
| `src/domain/` | pure rules: JavaScript-compatible JSON (`jsjson`), fingerprints, models, configuration and its validation, presets (`preset_texts` is generated from `packages/argus/src/presets/*.json`), answers and evaluations, ISO times |
| `src/services/` | files and processes: the configuration store and editor, atomic state files, the evaluation cache and its journals, the `run.lock` protocol, run reports |
| `src/harness_tests.blood` | shared test helpers; it moves into `src/testing/` once a second harness file joins it |
| `docs/changes-from-ts.md` | every difference from the TypeScript Argus, and the Blood gaps the port meets |

Keep every file under 1000 lines, aiming for about 600. Services fail with `clikit.Fault`, tagged `Exit` unless a specific `_tag` is needed; pure rules fail with `Invalid`.

## Compatibility

- Configurations, the evaluation cache, journals, run reports and `run.lock` are shared with the TypeScript Argus: both read what either writes, and either excludes the other while it holds the lock.
- Fingerprints are byte-identical: canonical JSON with keys in UTF-16 order, strings escaped and numbers spelled as JavaScript does, hashed with SHA-256. The digests in `fingerprint_tests.blood` are the ones `packages/argus/tests/storage/encoding.test.ts` pins; never change one without the other.
- Documents keep JavaScript's member order (array-index keys first, a repeated key's last value at its first position), so a saved configuration matches the TypeScript editor's output byte for byte.
- Model calls go through `curl` subprocesses with the key on stdin, never on the command line, and never through Blood's own TLS.

## Tests

- Name every test with its area prefix, because the ari checks select areas with `-k`: `config:` for configuration, validation, models and presets, `state:` for JSON spelling, fingerprints, answers, state files, the cache, the lock and run reports.
- Expected messages, hints and documents come from the TypeScript Argus; generate them from `packages/argus` rather than writing them by hand.
- Test services in a `std.r#test.TempDir` under `std.sys.Host`. Never read the real home directory, network or user configuration.
- Pin every bug fix with a test that fails without it.
