# Source and context

[Argus](../../pkg/argus/README.md) / Source and context

## Source discovery

Translation entries are paired automatically across `.po` files by `msgctxt` and `msgid`, including projects whose message IDs are keys rather than English sentences. Metadata and plural forms accompany each entry. GDScript test targets are named `test_*` methods. Naming and comment checks also apply to ordinary methods and constructors. Nested classes have distinct identities.

Tree-sitter supplies GDScript, TypeScript, TSX (which also reads JavaScript and JSX), and Blood syntax and declaration dependencies, plus Godot scene, resource and project-setting syntax. Argus's own gettext parser reads and validates catalogues as `gettext-parser` does, and keeps the original entries and their line numbers. A file whose syntax Argus does not understand is skipped, never silently dropped: `run`, `run --dry-run` and `report create` list it under `skipped` as `{ path, reason }`, name it in their text output and plan every other file, so one file no longer stops the review. A skipped file gets no checks, including no change check when it changed since `--base`. This covers grammar rejections, incomplete Godot resource records, unsupported GDScript and Godot string escapes, and invalid gettext catalogues. The reason names the file and line, and the column wherever Argus can point to one; gettext validation errors such as a duplicate entry or a plural-form mismatch name only the offending entry's line. A grammar rejection can also be valid code that a pinned grammar does not support yet. Plural catalogues must declare their `Plural-Forms` header. The default scan includes `.gd`, `.tres`, `.tscn`, `.po`, `.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.mjs`, `.cjs`, `.jsx` and `.blood` files, excluding `.git`, `.godot`, `.argus`, `addons`, `node_modules` and `dist`. Symlinks are skipped. Only selected files are available as implementation context. The scanner also reads non-excluded `project.godot` autoload mappings; excluded autoload scripts remain unavailable.

Bundled directory exclusions apply at every depth, including package-local `node_modules` and `dist` folders. Existing explicit `exclude` arrays are preserved; use patterns such as `**/dist/**` to exclude a directory name throughout a monorepo.

### TypeScript

New configurations include TypeScript automatically. Existing explicit `include` arrays stay unchanged. For a TypeScript-only project:

```sh
argus init
argus config set include '["**/*.ts", "**/*.tsx", "**/*.mts", "**/*.cts"]'
argus config preset test-meaningfulness test-promises
argus run --dry-run
argus run --limit 5
```

Argus extracts named functions, generators, methods, constructors, accessors, arrow-function variables and fields, and classes. The grammars accept TypeScript 5 variance annotations and `const` type parameters (`<in T>`, `<out T>`, `<in out T>`, `<const T>`) and auto-accessor fields, including `static`, `override` and `abstract accessor`. It preserves complete implementation bodies, JSDoc and comments. Overload signatures, interfaces and declarations supply contract evidence; declarations without implementations are not method checks. TSX bodies retain their JSX. React and Next.js runtime conventions are not modelled.

Static context follows lexical bindings, selected local helpers, declared parameter and return types, constructors, inherited contracts, relative imports and re-exports. Declared return types are followed without a body too: for `declare function`, interface methods and abstract methods, but not for a method that an interface inherits. A method that returns `this` gives the type of the receiver of the call, including a subclass. Relative `.js`, `.mjs` and `.cjs` references can resolve to their TypeScript counterparts; directory imports can resolve included `index` files. TypeScript `import = require()` and identifier `export =` declarations are supported. Arbitrary CommonJS `require()` calls, dynamic dispatch and full generic/union inference are not resolved. Argus does not run the compiler, resolve installed packages or execute project configuration. Unresolved expressions and omitted bodies are labelled in the review context; reference depth and byte limits still apply. A single-line unresolved expression of at most 120 characters is quoted verbatim. A longer or multi-line expression is written on one line with the arguments of every call in it elided, such as `app.get(…).listen(…)`, and keeps only its start and end if that line still exceeds 120 characters. A shortened diagnostic therefore never repeats argument objects or callbacks.

An import that is not relative is looked up in the files of the project, in this order:

1. A `#name` in the `imports` of the nearest `package.json`.
2. `compilerOptions.paths` and then `baseUrl` of the nearest `tsconfig.json`, with what it `extends` by a relative path. Comments and trailing commas are fine; `references` are not followed.
3. The packages of the repository, by the `name` in their `package.json`: `exports` with its conditions and one `*`, then `types`, `module` and `main`. Of the conditions, `types`, `import` and `default` come first, then the others in their order.

Only files that the review includes count, so a path into a build directory leads on to the next candidate. Argus reads these files as data, runs nothing and never looks into `node_modules`. A `tsconfig.json` whose base is missing, such as one that a framework generates, still counts with what it says itself; the context names the missing base only when an import leads nowhere and no manifest lists its package as a dependency.

Separate Bun, Vitest and Jest conventions recognise inline `test`/`it` callbacks, suites and lifecycle fixtures imported from `bun:test`, `vitest` or `@jest/globals`, including aliases, namespace imports and chained modifiers such as `each`, `skip` and `only`. Unbound runner globals are recognised in `.test.*`, `.spec.*` and `__tests__/` files. Each test declaration is reviewed once; parameter tables are not executed. Ancestor-suite fixtures are included without sibling-suite setup. Test factories, callbacks supplied by identifier and custom runner wrappers are not expanded. Existing checks, cache identities, reports and verification commands work with these targets.

### JavaScript

New configurations include `**/*.js`, `**/*.mjs`, `**/*.cjs` and `**/*.jsx`; [configuration](configuration.md#javascript) tells what to do with an older one, and how to leave built files out. For a JavaScript-only project:

```sh
argus init
argus config set include '["**/*.js", "**/*.mjs", "**/*.cjs", "**/*.jsx"]'
argus run --dry-run
```

Argus parses the four extensions with the TSX grammar and reports what that grammar refuses under `skipped`, as it does for TypeScript. Targets, test conventions (Bun, Vitest and Jest, including `require` and unbound globals in JavaScript test files), JSDoc, comments and context selection are those of TypeScript. JavaScript also follows CommonJS modules: `module.exports = { … }`, `exports.name = …` and a literal `require("./relative")` (including destructured and namespace bindings); a dynamic `require(name)` stays unresolved and is listed in the context. Functions on prototypes are methods of their class or constructor, whether assigned one by one (`Foo.prototype.bar = function () { … }`, `Foo.prototype.bar = bar`) or in a prototype object (`Foo.prototype = { bar() { … } }`), and calls through `Foo.prototype.bar`, `new Foo().bar()` and `this.bar()` inside a prototype method follow them. A function or class that is assigned to an object, such as `app.use = function () { … }` or `Foo.of = () => …`, is a target named after the object and the property. A relative `./x.js`, `./x.mjs` or `./x.cjs` reference resolves to the TypeScript file of the same stem first when both exist, and then to the JavaScript file; extensionless references try the TypeScript suffixes before the JavaScript ones. Path aliases, package `imports` and workspace packages resolve as for TypeScript. Dynamic dispatch, framework runtime behaviour and untyped return values are not inferred.

Member reassignment tracking is conservative: an assignment such as `obj.value = next` marks every same-named member in that module as reassigned, without identifying the receiver. Argus then avoids resolving untyped members from their initialisers, which may omit implementation evidence even for an unrelated object's member. Explicitly declared types can still supply resolution. This avoids treating a potentially replaced value as a reliable dependency.

### Blood

New configurations include Blood automatically, and so does a configuration without an `include`; add `"**/*.blood"` to `exclude` to leave it out. In a project with Blood code `argus init` also adds eleven [questions about it](configuration.md#blood-questions), so Argus asks about Blood without further setup. Existing explicit `include` arrays stay unchanged. For a Blood-only project:

```sh
argus init
argus config set include '["**/*.blood"]'
argus run --dry-run
```

| Group | Targets |
| --- | --- |
| `methods` | every `fn`: free ones, those of a type (`Fox.older`), and the operations of a `service`, `layer`, `trait` or `impl` |
| `classes` | every `struct`, `enum`, `service`, `layer` and `trait` |
| `tests` | every `test` and `prop` block; it is no method, so naming checks do not ask about its title |
| `files`, `changes` | the file, and the file when it differs from `--base` |

Constants, `bundle`s and other names for a type are evidence, not targets. The `//` and `///` comments that touch a declaration from above belong to it, and its attributes are part of its source.

Blood has no imports, so Argus looks a name up as Blood does: among the locals, then in the namespace of the file, which any file may add to, then as a dotted name. A name that two packages declare is taken from the package of the file, whose `package.blood` marks it; if only others declare it several times, it stays unresolved. The type before `.name()` is known for parameters, fields, literals, annotated names and the results of functions, where that type is a plain name; behind an `Option`, a list, a closure or a pattern it is not. What a context lacks for this reason is no finding about the code.

- A function is shown with the types and capabilities that its heading names, and what it uses. One that it calls beyond the reach of the context mode, or that does not fit, is shown by its heading alone: `needs` and `fails` say what it requires and how it fails.
- The call of a service shows the contract of that service. Which layer answers is decided where one is provided, so Argus does not choose one.
- A layer is shown with its service and the other layers of that service, a service with its layers, and a type with its functions, its `impl`s and up to three functions that make one.
- A test is shown with its helpers, the layers it provides and the functions that it calls. A test that starts a program shows no implementation.

The standard library and packages that no selected file declares are not shown. Argus does not run the Blood compiler, and it reads the syntax of Blood 0.0.25; a file that this grammar rejects is skipped and named.

## Context selection

Context modes:

| Mode | Supplied evidence |
| --- | --- |
| `target` | Target source and its comments |
| `class` | Complete method, class documentation, relevant declarations, local helpers and inherited contract; whole target for other groups |
| `references` | Local context plus selected external implementations, conventional test fixtures and evidence from registered framework integrations; oversized class targets use a budgeted overview with explicit omissions |
| `file` | Complete containing file |

Naming and documentation start with the local contract. Both distinguish a concrete unexplained assumption (`needs_explanation`) from missing evidence (`insufficient_context`). A documented intentional override can retain its shared method name. Comments explain intent but do not prove that callers enforce a precondition.

Reference selection resolves class names, literal load/preload aliases, constructor receivers, typed parameters and fields, casts, declared returns, autoload mappings, scene root scripts and unambiguous literal node lookups. Calls, attributes and node lookups inside a lambda belong to the method or member initialiser that holds it, with the lambda's parameters and locals shadowing names outside it and the enclosing method's locals remaining visible. A bare `super()` calls the method of the same name in the nearest ancestor that declares it, and in `_init` the parent's `_init`. Test contexts include conventional setup/teardown methods. Fixtures are supplied as evidence, not a guarantee about a framework's lifecycle ordering. For unresolved test receivers, matching methods from scene scripts and scripts loaded through fixture-used declarations are included as explicitly labelled implementation candidates. Unused preload declarations do not supply candidates. Signals and dynamically constructed objects can remain unresolved.

Related code is selected within an allowance of 65,000 bytes (85,000 in the expanded pass) including the primary source, with directly called methods prioritised over further helpers. Method bodies are never cut in half. Dependencies that do not fit are explicitly listed as omitted, and unresolved-expression diagnostics have an 8,000-byte allowance with an omitted count. A project resolves and measures each TypeScript or JavaScript declaration and GDScript method once and shares the result across every target that reaches it, so the selected evidence does not depend on the order in which targets are reviewed. Godot resource and scene targets attach each `res://` file they name whole while it fits; a referenced scene that does not fit is narrowed to its wiring records (`ext_resource`, `node` and `connection`) with a "Narrowed to scene wiring" note, and the selection states this scope. A resource question in the default `class` context reviews the resource or scene alone, and its scope says that the files it names are deliberately omitted rather than attached. Only resources and scenes Argus parsed as Godot resources supply scene wiring; a baseline scene supplied as plain text does not. These limits do not certify completeness: the evaluator must choose insufficient context when omitted evidence is essential. The target itself stays complete and can still exceed the request limit. Explicit `contextFiles` supply complete files and override automatic snippets; a pattern that matches nothing is an error.

Translations include parallel catalogue entries, literal key usages, and text from the same method or linked resource records. Usages come from method and resource targets only, so a changed file is not counted twice, and the usage note reports how many sites were supplied. Catalogue entries and literal usages are indexed once per scanned project rather than searched again for every entry. Resource catalogues are narrowed to complete relevant records rather than attached wholesale. Parallel locales are not assumed to be authoritative source translations; computed keys and runtime UI meaning can remain unknown. Change reviews label dependencies separately from the baseline commit and the current working tree, including deleted files' baseline dependencies. A baseline file whose historical syntax the parser rejects is supplied as plain text with a context note instead of blocking the review; the working tree must still parse.

If an answer is `insufficient_context`, Argus can make **one** expanded attempt with additional evidence: one more cross-file hop and, for methods, up to three statically resolved caller examples, including their complete bodies and local argument preparation. Supporting usage/scene/translation evidence has a 16,000-byte allowance; omissions are disclosed. No expansion is billed when no new source evidence is available or when the expanded payload exceeds `maxRequestBytes`. The initial answer is retained in the cache and stays in reports as `initialEvaluation` (a context review candidate) while the expanded review is pending, including when `--follow-up-limit 0` disables it. Expanded answers have their own evidence checksum, are resumed without repeating the initial call, and are never expanded again. Reports expose the review stage, expansion notes and static-analysis gaps.

`maxQuestions` defaults to 32 and `maxRequestBytes` to 100,000. Requests with the same context are batched after cached questions are removed. An individual check exceeding the byte limit is reported as **blocked** and never marked checked; other checks can proceed. `run` and `run --dry-run` exit non-zero while blocked checks remain. Argus never silently truncates source. The byte limit is a conservative client bound, not a token estimate or a guarantee that a model will accept or consider every part of a request; [provider context limits](models.md#requests-and-limits) still apply.

## Large classes

Large class targets in class/reference context use a partial architecture overview: class declarations, method/dependency inventory and whole selected method bodies. Omitted evidence and coverage are explicit; a complete-source checksum invalidates the overview even if an omitted body changes. Method-level checks still require their complete target. Explicit `file`/`target` modes and additional `contextFiles` remain complete and can still exceed the configured request limit. An overview enables candidate discovery, not proof that the entire class was inspected.
