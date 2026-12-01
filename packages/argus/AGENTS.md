# Argus - Agent Guidelines

The root [`AGENTS.md`](../../AGENTS.md) applies here. User-facing behaviour is in [`README.md`](README.md) and [`docs/`](docs).

- **Parsing:** Argus extracts GDScript, TypeScript/TSX, Godot resources and gettext entries through parser adapters. The TypeScript and TSX grammar WASM is rebuilt from a patched upstream; `src/languages/typescript/grammar/README.md` holds the patch, toolchain versions and checksums.
- **Command flow:** `argus check` plans without API calls, `run` evaluates missing answers, `report create` saves a review snapshot, report retrieval commands read that snapshot, and `verify --import` saves independently reviewed verdicts. Change questions require `--base <revision>`. Model flags are candidates, not verified defects.
- **State:** use an external `--config` to keep state outside the reviewed project. Run reports in `<state>/reports/` are compact result indexes kept to the newest `keepRunReports`; `cache/requests/` holds receipts, and keeps payloads only with `keepRequestPayloads: true`. `report create` writes an `.index.json` beside each snapshot, and `report list` reads only that file; snapshots without one are legacy.
- **Memory:** the baseline project reuses the working tree's parsed source file when path and source match, so adapters treat parsed files as immutable and per-file caches depend only on path and source. Hash through the streaming `storage/fingerprints` and write large JSON through `writeJson`.
- **Extraction:** search a tree once with `nodeGroups` from `syntax/node-index` instead of repeating `descendantsOfType`. TypeScript selection shares the records of `reference-graph.ts`, and GDScript replays `resolution-trace.ts`.
- **Handoff:** agents fetch one part with `argus report batch N --snapshot <id>`, which numbers batches the same way as `report create --llm`.
- **Performance tests** pin structural counters (navigation getter calls, resolver calls, batching passes), and each one must fail on the previous code. web-tree-sitter's `parent` and sibling getters cost O(index in parent), so use `src/syntax/sibling-index.ts` instead of walking them.
- **Build:** the single file embeds all grammar WASM and HTML viewer assets; `bun packages/argus/scripts/smoke.ts` checks a copied build without adjacent assets or API calls.
