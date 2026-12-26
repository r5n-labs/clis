# Ariadne (Blood) - Agent Guidelines

Ariadne written in Blood: one package, namespace `ariadne`, built to one native executable, `ari`. It replaces [`packages/ariadne`](../packages/ariadne/AGENTS.md) once it ships; until then the TypeScript package stays the released Ariadne and is not changed for the port. The root [AGENTS.md](../AGENTS.md) and [docs/blood-layout.md](../docs/blood-layout.md) still apply; this guide covers what is particular to Ariadne. Every deliberate difference from the TypeScript Ariadne is listed in [docs/changes-from-ts.md](docs/changes-from-ts.md), and a difference that is not listed there is a bug.

## Toolchain

| Task | Command |
|------|---------|
| Fetch the locked packages, once per checkout | `~/.blood/bin/blood pkg fetch` |
| Type check, then lint (must report no findings) | `~/.blood/bin/blood check`, `~/.blood/bin/blood lint` |
| Run every test | `sh ariadne/scripts/test.sh` |
| Run one area | `sh ariadne/scripts/test.sh -k cli:` |
| Record what TypeScript gives | `sh ariadne/scripts/record.sh "$PWD"` |

- `scripts/test.sh` builds `.build/ari` and runs the tests with `ARIADNE_BIN` naming it, so always run tests through the script. Set `BLOOD` to use another compiler path.
- Never put `.build/ari` on `PATH`: the hooks of this repository call the released `ari` by its bare name.
- `.blood/` and `.build/` are ignored. `blood test` exits 2 when `-k` matches nothing.

## Layout

Sources live under `src/`, in the folders of [docs/blood-layout.md](../docs/blood-layout.md). Every `foo_tests.blood` sits beside `foo.blood`.

| Path | Holds |
|------|-------|
| `main.blood`, `cli/` | the entry point, the version, the help of the program itself, and the refusal of every command that is not ported |
| `domain/text/` | JavaScript's rules for text: UTF-16 units (`units.blood`), white space (`space.blood`), case (`case.blood`), the four normal forms (`normal.blood`), and the generated Unicode tables (`*_tables.blood`) |
| `testing/` | shared test helpers and the recordings |
| `docs/changes-from-ts.md` | every difference from the TypeScript Ariadne |

Rules live in `domain/`, which reads at most; files, locks and processes live in `services/` and `platform/`.

## Text

ari compares and changes text by JavaScript's rules, and Blood's own differ. Never call `trim`, `lower`, `<` or `len` of Blood on a text where TypeScript calls its counterpart; use these:

| TypeScript | Here |
|------------|------|
| `s.trim()`, `s.trimEnd()`, `s.trim() === ""` | `js_trimmed(s)`, `js_trimmed_end(s)`, `is_js_blank(s)` |
| `s.toLowerCase()`, `s.toUpperCase()` | `js_lower(s)`, `js_upper(s)` |
| `s.normalize("NFC")` | `normalised(s, .Nfc)`, also `.Nfd`, `.Nfkc`, `.Nfkd` |
| `a < b`, `sort()` | `utf16_cmp(a, b)` |
| `s.length`, `s.slice(0, n)`, `s.slice(-n)` | `utf16_len(s)`, `utf16_prefix(s, n)`, `utf16_suffix(s, n)` |

- `utf16_prefix` and `utf16_suffix` never split a character. JavaScript's `slice` can cut a surrogate pair and leave half of it; look at each call that can do so.
- White space, the order and the cuts by UTF-16 units were taken over from argus (`domain/text.blood`, `domain/json/string.blood`, `domain/syntax/utf16.blood`). They move to `clikit` with the other shared code of the Blood CLIs.
- `scripts/unicode-tables.ts` writes the tables from the Unicode data of the Bun that runs it, 17.0 with Bun 1.5.0. Never edit them: `bun test ariadne/scripts` compares their digest, and makes them again when Bun has the same Unicode version. To move to a Bun with another Unicode version, run `bun ariadne/scripts/unicode-tables.ts` and record again.
- The tests compare every code point by a digest for each block of 4,096, and random sequences one by one. A recording compares 20,000 more sequences that it does not keep; `ARIADNE_ROUNDS=<count>` sets another number.

## Recordings

Expected results come from the TypeScript Ariadne, never from a hand or from the Blood binary. A test opens a `recording(name)`, asks it a query of `scripts/reference.ts` for each step with `answer`, compares with `assert_same` and ends with `close_recording`.

- `scripts/test.sh` reads the answers from `fixtures/typescript/<name>.txt`, so the tests need neither Bun nor `packages/ariadne`.
- `scripts/record.sh <checkout>` lets the TypeScript code in `<checkout>` answer, asserts that Blood agrees, and then writes the answers. Read the diff of the fixtures before you commit it.
- A query runs with a temporary directory as its working directory and home, and with no other variables than `HOME`, `PATH`, `TMPDIR` and two that keep git from settings and repositories outside that directory; `scripts/reference-network.ts` makes every `fetch` fail.
- `scripts/reference-kit.ts` holds what the queries share. Give each area a file of its own, `scripts/reference-<area>.ts`, and add one line for it to `scripts/reference.ts`.

## Tests

- Name every test with its area prefix, because the ari checks select areas with `-k`: `cli:` for what the program answers itself and for the recordings, `text:` for case, white space, order and normal forms.
- Test services in a `std.r#test.TempDir` under `std.sys.Host`. Never read the real home directory, network or user configuration.
- Pin every bug fix with a test that fails without it.
