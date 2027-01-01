# Upgrading

[Argus](../../pkg/argus/README.md) / Upgrading

Update with `npm install -g @r5n/argus@latest`, then read the sections from the version that you had. In every step so far the files in `.argus/` stayed valid, and `argus run --dry-run` shows what a run would ask before it costs anything. Windows and Intel Macs have no version after [0.7](#platforms); Alpine needs a version after 0.11.0.

## From 0.11 to 0.12

Argus 0.12 reads [JavaScript](source-and-context.md#javascript), the files `.js`, `.mjs`, `.cjs` and `.jsx`, and follows imports through [path aliases and the packages of the repository](source-and-context.md#typescript). Nothing in `.argus/` has to be converted.

| Your configuration | What happens to JavaScript files |
| --- | --- |
| names no `include` | they are reviewed from now on, with every question of the groups `methods`, `classes`, `tests` and `files`; that costs requests |
| has an `include`, as `argus init` writes it | nothing, unless a pattern matches them; `argus run --dry-run` says that they are left out |
| has an `include` that matches them | the questions of `files` and `changes` are asked again, because Argus read these files as plain text before, and those of `methods`, `classes` and `tests` are asked for the first time |

Run `argus run --dry-run` to see how much a run would ask, and [leave out what a tool has built](configuration.md#javascript) before the first run.

In TypeScript, an import such as `@/queue` or `@acme/queue` was a name without code before. Now the model sees the code behind it, so the questions about each method, class or test that uses one are asked again, once. In a repository of many packages that can be half of them. The questions about everything else keep their answers.

## From 0.9 to 0.10

Nothing changes for a configuration that you have: it asks what it asked, and saved answers keep counting. If it reviews Blood code and has none of the [questions about Blood](configuration.md#blood-questions), `argus run --dry-run` names the command that adds them.

A script that creates a configuration with `argus init`, or extends one with `argus config preset all`, gets the eleven questions about Blood as well when the project has Blood code, and a run asks them. `init` and `preset all` add only those that are missing, and a question about Blood that you changed stays as it is; both say so in one line, `init --json` in `note`. A project without Blood code gets what it got before. To do without the questions, remove them with `argus config question <group> <id> --remove`, or leave Blood out of the review as [below](#from-08-to-09).

An HTML report is about 217 KB smaller, because its page is plain JavaScript now and no longer brings React. It shows the same.

## From 0.8 to 0.9

Argus 0.9 reads [Blood](source-and-context.md#blood). Nothing in `.argus/` has to be converted, and saved answers keep counting: a project without `.blood` files plans no more than before.

| Your configuration | What happens to `.blood` files |
| --- | --- |
| names no `include` | they are reviewed from now on, with every question of the groups `methods`, `classes`, `tests` and `files`; that costs requests |
| has an `include`, as `argus init` writes it | nothing, unless a pattern matches them |
| has an `include` that matches them | the questions of `files` and `changes` are asked again, because Argus read these files as plain text before, and those of `methods`, `classes` and `tests` are asked for the first time |

`argus config preset blood` adds the [eleven questions about Blood code](configuration.md#blood-questions).

Run `argus run --dry-run` to see how much a run would ask. To leave Blood out, add the pattern to `exclude`. `argus config set` replaces the whole list, so name the patterns that you have as well; these are the ones that hold without an `exclude`:

```sh
argus config set exclude '["**/.git/**", "**/.godot/**", "**/.argus/**", "**/addons/**", "**/node_modules/**", "**/dist/**", "**/*.blood"]'
```

## From 0.7 to 0.8

Argus 0.8 is a native program instead of a script that Bun runs. Commands, options, `_tag`s, JSON documents, exit codes and the files in `.argus/` are the same, and [changes from the TypeScript Argus](changes-from-ts.md) lists every exception.

### Platforms

| Platform | Argus |
| --- | --- |
| macOS on Apple silicon; Linux on x64 and arm64 with glibc 2.36 or later | 0.8 |
| Alpine (musl) | after 0.11.0 |
| Windows, Intel Macs, Linux with an older glibc | stay on 0.7 |

On Alpine, and on any Linux without glibc, a static program starts instead, which is slower at heavy work. A glibc older than 2.36 is not supported.

On Windows, Intel Macs or Linux with an older glibc, name the version when you install: `npm install -g @r5n/argus@0.7`. It needs [Bun](https://bun.sh) 1.2.20 or later on the machine, as before, and gets no further releases. Without the version you get a native one, which does not run there: npm refuses to install it on Windows, on Intel Macs `argus` exits 1 and names the platforms that it runs on, and with an older glibc the system reports the missing version.

### Steps

1. Update the package: `npm install -g @r5n/argus@latest`. If you installed 0.7 with Bun, remove that one first with `bun remove -g @r5n/argus`, so that `PATH` holds one `argus`.
2. Make sure that `curl` is on `PATH`. `argus run` sends its requests with it. macOS has it; a slim container image may not.
3. If a script starts `dist/cli.js` of the package, let it start `argus` instead. That file is gone.
4. If you gave Argus a certificate through `NODE_EXTRA_CA_CERTS`, name a file in `SSL_CERT_FILE` or `CURL_CA_BUNDLE`. These take the place of the certificates that curl trusts by default, so the file has to hold every one that you need.
5. Run `argus run --dry-run` in a project that you reviewed before. Saved answers count as checked, so it should plan no more than 0.7 did.

Nothing in `.argus/` has to be converted. Both versions read what the other wrote and respect each other's lock, so you can go back with `npm install -g @r5n/argus@0.7`.

### What else is different

- Bun is not needed any more, neither to install Argus nor to run it.
- Text output is plain: no frames, and no colours but those of a failure. A failure begins with `error:`, its advice with `hint:`. At a terminal the help breaks its lines between words, `error:` is red and the hint dimmed; a pipe, `--json`, `NO_COLOR` and `TERM=dumb` get no colours. Scripts that read text should use `--json`.
- Questions and the menu are drawn on stderr, so `argus -i` and prompts need a terminal there too.
- `NODE_TLS_REJECT_UNAUTHORIZED=0` no longer turns the check of certificates off, and a SOCKS proxy in `ALL_PROXY` is used instead of being passed over.
- A signal during `argus run` first lets Argus save the answers that have arrived.
- A configuration that is not UTF-8 is refused. 0.7 replaced each invalid byte and went on.

## From 0.6 to 0.7

Each removed command exits with code 2, the `_tag` `RetiredCommand` and a hint that names its replacement; `argus --help --json` lists them under `retired`.

Upgrade Argus and [Ariadne](https://github.com/r5n-labs/clis/blob/develop/pkg/ariadne/README.md) together. An older Ariadne starts `argus check`, which Argus rejects since 0.7 with exit 2 and `RetiredCommand`, and the Ariadne release published with Argus 0.7 fails against Argus 0.6 on the unknown `run --dry-run` option.

| 0.6 command | Now |
| --- | --- |
| `argus check` | `argus run --dry-run` (same JSON document, plus `skipped`) |
| `argus verify --import <file>` | `argus report verify <file>` |
| `argus report evidence <id>` | `argus report show <id>` (takes review and evidence IDs) |
| `argus report batch <n>` | `argus report export <n>` |
| `argus report html [path]` | `argus report export --html [path]` |
| `argus report create --llm` | `argus report create`, then `argus report export` |
| `argus report create --llm --summary` | `argus report create` |
| `argus report create --html <path>` | `argus report create`, then `argus report export --html <path>` |
| `argus config show` | `argus config --json` (or `argus config` without a terminal) |
| `argus config preset add <names...>` | `argus config preset <names...>` |
| `argus config preset upgrade` | remove `methods/comment-accuracy` and `tests/test-quality` with `argus config question <group> <id> --remove`, then add `comment-contradictions contract-explanations test-meaningfulness test-promises` |
| `argus config question add <group> --file <json>` | `argus config question <group> --file <json>` |
| `argus config question edit <group> <id> --file <json>` | `argus config question <group> <id> --file <json>` |
| `argus config question remove <group> <id>` | `argus config question <group> <id> --remove` |
| `argus config set` or `argus config set <key>` (prompted for the rest) | `argus config set <key> <value>` (both are required; a missing one exits 2), or "Edit settings" in the `argus config` menu |

The `comments` and `tests` presets are gone; questions that they added stay in existing configs and keep their review queues. Scripts translate as follows:

```sh
argus check --base main --json             # before
argus run --dry-run --base main --json     # now
argus verify --import verdicts.json        # before
argus report verify verdicts.json          # now
argus report batch 2 --snapshot "$id"      # before
argus report export 2 --snapshot "$id"     # now
```
