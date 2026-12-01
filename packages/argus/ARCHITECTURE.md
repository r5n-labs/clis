# Argus architecture

Argus keeps review orchestration independent of programming languages, file formats, frameworks and model providers. The source-analysis pipeline accepts an `AnalysisServices` implementation. Production registration lives in `src/composition/analysis.ts`; the shipped include/exclude profile is separate data in `src/composition/scan-profile.ts`.

| Owner | Responsibility | Extension contract |
| --- | --- | --- |
| `languages/<language>/` | Syntax, symbols, inheritance, calls, declarations and literal usage | Extend `SourceAdapter`; return `SourceCapabilities` |
| `formats/<format>/` | File syntax and semantic entries, such as catalogue messages or resource records | Extend `SourceAdapter`; return `SourceCapabilities` |
| `frameworks/<framework>/` | Configuration, runtime bindings and wiring between files | Implement `FrameworkIntegration` and language-specific runtime contracts where needed |
| `reviews/<category>/` | Supporting evidence or primary-source policy for a category, independent of source syntax | Implement `ReviewContextContributor` or `TargetContextPolicy` |
| `syntax/` | Shared Tree-sitter runtime initialisation, syntax validation, parser/tree lifetime management and node lookup | `TreeSitterParser`, `nodeGroups`; grammars and extraction remain with adapters |
| `analysis/` | Adapter registration, ownership validation and per-project capability instances | `AnalysisServices` |
| `contexts/`, `services/`, `storage/`, `reports/` | Budgets, context assembly, scheduling, hashing, caching and output | Consume contracts and semantic targets |

## Adding support

1. Extend `SourceAdapter` in the owning language or format directory. Implement file recognition, parsing and context capabilities. Use its protected `sourceFile()` factory to attach the adapter identity and language label. Preserve the original file text.
2. Prefer an established parser. Tree-sitter adapters use `syntax/TreeSitterParser` for runtime and tree lifetime management; they own grammar loading and interpretation. Gettext delegates catalogue syntax to `gettext-parser`; its source-range locator only maps parsed entries back to original text.
3. Return semantic `SourceTarget` records. Keep parser nodes and language-specific symbol graphs private to the adapter. Other languages do not have to implement the GDScript symbol model.
4. Supply reference selection, literal usage and declaration capabilities where supported. An absent capability means unavailable evidence. A provider must identify unresolved dependencies, omissions and the limits of its selection; it must not claim completeness without evidence.
5. Register the adapter in composition and update the shipped scan profile if its files should be included by default. Add a framework integration only for framework behaviour. GDScript receives Godot runtime resolution through `ScriptRuntime`; it does not import the Godot implementation. TypeScript receives runner classification through its `TestConvention` contract; Bun/Vitest/Jest conventions live under `frameworks/test-runners/` and cannot import its parser or symbol graph.
6. Test extraction and context selection using fixtures, including cache invalidation when supplied dependencies change. Both working-tree and Git-baseline scanning use `ProjectAssembler` and the same registry. A baseline file with the same path and source as the working tree reuses its parsed `SourceFile`, so adapters must treat parsed files as immutable and derive anything they cache per file from its path and source alone; state that depends on other files belongs to the project context.

The registry rejects duplicate adapter IDs, overlapping file ownership, conflicting primary-context policies and inconsistent file or target identities. Architecture overviews are a registered review policy; the context builder knows only the resulting target and its omission notes. Framework configuration files are declared by integrations and still obey exclusions and symlink restrictions. Context instances are isolated by project snapshot, so baseline symbols and working-tree symbols cannot share a mutable index.

Translation evidence consumes message identities and literal-usage capabilities. Gettext parsing belongs to the gettext adapter; resource record selection belongs to its format adapter. A different catalogue format can contribute the same semantic identity without reproducing gettext names or syntax. Future metadata normalisation must stay with the owning adapter and review policy; generic hashing must not strip language-specific text.

The pinned gettext parser has a [tracked Bun patch](../../patches/gettext-parser@10.0.0.patch) for own-key duplicate detection, so message IDs such as `constructor` are not mistaken for duplicates. Version 10 rejects unfinished strings at end of input itself when validation is on. Frozen installs apply the patch before Argus bundles it; the copied-executable smoke includes a message ID that depends on this correction.

## Enforcement

`tests/architecture/boundaries.test.ts` checks static imports, type imports, re-exports and literal dynamic imports. Shared orchestration cannot import concrete language, format, framework or review implementations. Language and format implementations cannot import one another. Review contributors consume contracts rather than parsers. Frameworks can compose format readers and explicit runtime contracts, but cannot import a language's concrete analyser.

The two composition entry points are deliberate: commands may assemble production services, and configuration validation may read the data-only scan profile. Syntax highlighting has its own report presentation registry and does not participate in source analysis.

`tests/architecture/adapters.test.ts` exercises a deliberately limited fixture adapter through scanning, dependency context, caching, report evidence and Git baselines. It also joins different catalogue formats with language usage evidence. This proves the extension path independently of production parsers. `tests/languages/typescript*.test.ts` covers the production TypeScript adapter, runner conventions, scoped dependency selection, excluded evidence, caching, reports and isolated Git baselines.

The TypeScript adapter uses pinned, patched TypeScript and TSX grammars checked in under `src/languages/typescript/grammar/`; its README records provenance, checksums and the rebuild procedure. Builds embed both WASM assets. Syntax trees are released after extraction; only private lexical scopes, declarations and reference expressions remain. `ModuleIndex` resolves relative paths within the supplied snapshot, `SymbolResolver` follows static bindings, and `ReferenceSelection` applies depth/byte limits with omission diagnostics. Framework conventions classify call identities through a small language-owned contract. Shared orchestration contains no TypeScript syntax or test-runner names. This is bounded source analysis, not the TypeScript compiler's module resolver or type checker.

`TreeSitterParser.read()` owns the syntax tree for the duration of its synchronous extraction callback and deletes it before returning, including when extraction throws. Extractors must return independent data such as strings, positions and symbol records; they must not retain Tree-sitter nodes or return asynchronous work that accesses them later. Extraction searches a tree for node types once with `nodeGroups` and reads the nodes below each declaration from that index; repeating `descendantsOfType` per declaration makes extraction grow with nesting and file size.

Run `bun test packages/argus/tests`, `bun check -p packages/argus` and `bun biome check packages/argus` after extending these contracts. If a real language feature needs a new capability, extend the contract and its tests before adding special cases to orchestration.

## Model providers

Review execution consumes the `Evaluator` contract. Model selection, credentials, HTTP envelopes and response validation belong to `providers/`; source adapters and review questions do not depend on a particular model. The run command and benchmark use the same model selection path.

The current adapters support TypeSafe's System One API and Cloudflare's Clef family, which share typed choice questions and probability answers. The shared transport owns retries, pacing and timeouts. Cloudflare's REST envelope is unwrapped before the common answer validator checks question IDs, choices, probabilities and usage. A different response protocol needs an adapter that returns the same validated evaluation contract.

`providers/models.ts` resolves configured selectors to a provider, canonical model identity, wire selector and request limits. Existing TypeSafe model identifiers keep their cache identities. Clef's short and full selectors share a canonical identity, so switching spelling reuses answers while switching models requires new evaluations. Request recovery uses the same identity. Provider limits apply during planning and batching, keeping offline previews consistent with execution.

To add a compatible decision model, extend model resolution and the owning provider's mapping. To add a provider, implement its transport adaptation and register it in the evaluator factory. Keep credentials outside saved configuration, preserve exact supplied source, and verify the real request/response contract with synthetic credentials. General chat models need an explicit decision adapter; accepting arbitrary text as a probability answer would violate the review contract.

## Review verification

`verification/ReviewSnapshotStore` captures project file hashes before export, saves the report and resolves completed templates against that snapshot. It uses the shared project-file traversal and exclusion rules; it does not parse source or depend on a language adapter. The pure template generator is shared by CLI handoffs and browser copy controls. Filesystem access and submission validation remain outside the browser bundle. `verification/snapshot-index` derives each snapshot's candidate index, a separate file that `report list` reads without opening the snapshot; it is rewritten on every save and names its snapshot, project and protocol. `VerificationStore` validates current review identities and evidence before persisting verdicts; version-1 imports and resolved version-2 templates share that path.

`reports/SharedEvidence` separates exact source fragments from context metadata. Referenced contexts have `sourceId` and related `evidenceId` fields; they are a distinct type from the complete contexts sent to the model. New saved snapshots store identical path/source fragments once. The snapshot reader checks hashes, restores complete contexts and validates the report at the file boundary; previous inline snapshots remain readable.

`reports/ReviewCatalogue` supplies individual check/evidence retrieval and self-contained batches; `reports/candidates` defines candidates and their index entries. Retrieval commands use the saved report without scanning current source or overlaying newer verdicts, keeping batch membership stable. Creating a new snapshot applies current verification records. Queue routing uses question `reviewQueues` metadata; no language, project, question-name or translation rules belong in the catalogue. Queue metadata does not participate in evaluation fingerprints, context budgets or review identity. Preset queue defaults live with the presets.
