# Argus (Blood) - Agent Guidelines

Argus written in Blood: one package, namespace `argus`, built to one native executable. It replaces [`packages/argus`](../packages/argus/AGENTS.md) once it ships; until then the TypeScript package stays the released Argus and is not changed for the port. The root [AGENTS.md](../AGENTS.md) and [docs/blood-layout.md](../docs/blood-layout.md) still apply; this guide covers what is particular to Argus. Every deliberate difference from the TypeScript Argus is listed in [docs/changes-from-ts.md](docs/changes-from-ts.md), and a difference that is not listed there is a bug.

## Toolchain

| Task | Command |
|------|---------|
| Fetch the locked packages, once per checkout | `~/.blood/bin/blood pkg fetch` |
| Type check, then lint (must report no findings) | `~/.blood/bin/blood check`, `~/.blood/bin/blood lint` |
| Run every test | `sh argus/scripts/test.sh` |
| Run one area | `sh argus/scripts/test.sh -k state:` |
| Record what TypeScript gives | `sh argus/scripts/record.sh "$PWD"` |

- The workspace pins the toolchain in `workspace.blood`. `package.blood` depends on `clikit` by path, with `allow_ffi`.
- `scripts/test.sh` builds `.build/argus` and `.build/lock-racer`, and runs the tests with `ARGUS_BIN` naming the first, so always run tests through the script. Set `BLOOD` to use another compiler path.
- `.blood/` and `.build/` are ignored. `blood test` exits 2 when `-k` matches nothing.

## Layout

Sources live under `src/`, in the folders of [docs/blood-layout.md](../docs/blood-layout.md). Every `foo_tests.blood` sits beside `foo.blood`. The names in brackets are the TypeScript files that a file follows.

| Path | Holds |
|------|-------|
| `main.blood`, `cli/` | the entry point, the version and the command line |
| `domain/json/` | JSON as JavaScript has it: number and string spelling, member order, key comparison, compact and pretty text, building and reading members |
| `domain/config/` | the configuration (`config/types.ts`), questions, validation in the TypeScript order (`config/validation.ts`), review models (`providers/models.ts`), presets and the bundled questions with their upgrades and review queues (`presets/`); `preset_texts.blood` is generated from `packages/argus/src/presets/*.json` |
| `domain/review/` | answers and evaluations (`schemas.ts`, `domain/evaluation.ts`), fingerprints (`storage/fingerprints.ts`) |
| `domain/text.blood`, `domain/iso_time.blood`, `domain/invalid.blood` | JavaScript white space, ISO times, the failure of a value that breaks a rule |
| `services/config/` | finding and loading the configuration (`config/loader.ts`), the editor (`ConfigEditor.ts`) |
| `services/state/` | atomic state files, the evaluation cache, its journals, `run.lock` (all `EvaluationStore.ts`), run reports (`RunReports.ts`) |
| `services/fault.blood` | failures as `clikit.Fault` |
| `platform/` | `child.blood`, the processes Argus starts; `file_mode.blood`, permission bits of an open file |
| `testing/` | shared test helpers, the recordings, and the program of the lock races |
| `docs/changes-from-ts.md` | every difference from the TypeScript Argus |

Rules live in `domain/`, which reads at most; files, locks and processes live in `services/` and `platform/`.

`testing/lock_racer.blood` is the only file with a namespace of its own, `argus.lock_racer`: Blood builds a second program only from a `pub fn main` in another namespace. It calls `argus.race_lock` and nothing else, and no package ships it.

## State

- Configurations, the evaluation cache, journals, run reports and `run.lock` are shared with the TypeScript Argus: both read what either writes, and either excludes the other while it holds the lock.
- Fingerprints are byte-identical: canonical JSON with keys in UTF-16 order, strings escaped and numbers spelled as JavaScript does, hashed with SHA-256. A changed digest orphans every cached answer.
- Documents keep JavaScript's member order (array-index keys first, a repeated key's last value at its first position), so a saved configuration matches the TypeScript editor's output byte for byte.
- Every state file goes through `services/state/files.blood`: written beside its target and renamed over it, directories 0700, files 0600. `write_compact` hands a document to its file in pieces of about one MiB; never build the text of a run report as one string.
- One parse of a configuration reads each bundled question at most once. Pass the `Bundled` of the operation on instead of making another; `Bundled.parses` counts the reads and the tests bound it.
- `run.lock` is overwritten in place, never moved, and only under `run.lock.reclaim`. Whoever changes `run_lock.blood` runs `record.sh "$PWD" -k state:`, whose races mix Blood with TypeScript processes.
- Model calls go through `curl` subprocesses with the key on stdin, never on the command line, and never through Blood's own TLS.

## Recordings

Expected documents, messages, hints and files come from the TypeScript Argus, never from a hand or from the Blood binary. A test opens a `recording(name)`, asks it a query of `scripts/reference.ts` for each step with `answer`, compares with `assert_same` and ends with `close_recording`.

- `scripts/test.sh` reads the answers from `fixtures/typescript/<name>.txt`, so the tests need neither Bun nor `packages/argus`.
- `scripts/record.sh <checkout>` lets the TypeScript code in `<checkout>` answer, asserts that Blood agrees, and then writes the answers. Read the diff of the fixtures before you commit it.
- A query runs with a temporary directory as its working directory and home, and with no other variables than `HOME`, `PATH` and `TMPDIR`; `scripts/reference-network.ts` makes every `fetch` fail. Never add a query that calls a model.
- `scripts/reference-config.ts` and `scripts/reference-state.ts` hold the queries by area; `scripts/reference-kit.ts` holds what they share.

## Tests

- Name every test with its area prefix, because the ari checks select areas with `-k`: `config:` for configuration, validation, models and presets, `state:` for JSON spelling, fingerprints, answers, state files, the cache, the lock and run reports.
- Test services in a `std.r#test.TempDir` under `std.sys.Host`. Never read the real home directory, network or user configuration.
- To act between two steps of a protocol, or to make a write fail, wrap a std service in a test layer (`Meanwhile`, `Untouched`, `FullDisk`) instead of adding a seam to the source.
- Pin every bug fix with a test that fails without it.
