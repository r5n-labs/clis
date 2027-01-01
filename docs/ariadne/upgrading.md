# Upgrading

[Ariadne](../../pkg/ariadne/README.md) / Upgrading

Update with `npm install -g @r5n/ariadne@latest`, or let `ari update --apply` do it with the package manager that installed ari. Then run `ari doctor` in a repository that uses ari: it names what is out of date, with the command that fixes it.

## From 0.18 to 0.19

From this version on Ariadne is a native program instead of a script that Bun runs. Commands, options, `_tag`s, JSON documents, exit codes, the files in `.ari/` and `~/.ari/`, and the hooks that ari installed stay the same. [Changes from the TypeScript Ariadne](changes-from-ts.md) lists every exception.

### Platforms

| Platform | Ariadne |
| --- | --- |
| macOS 15 or later on Apple silicon; Linux on x64 and arm64 with glibc 2.36 or later, on arm64 with a CPU from Armv8.2 on that has the dot product instructions | this version |
| Alpine (musl) | after 0.23.1 |
| Windows, Intel Macs, an older macOS, Linux with an older glibc or an older arm64 CPU | stay on 0.18 |

On Alpine, and on any Linux without glibc, a static program starts instead, which is slower at heavy work. A glibc older than 2.36 is not supported.

On Windows, Intel Macs, an older macOS, Linux with an older glibc or an older arm64 CPU, name the version when you install: `npm install -g @r5n/ariadne@0.18`. It needs Bun, as before, and gets no further releases. Turn its update notice off there with `ari update --notify off`, and do not run `ari update --apply`: both would lead to a version that does not run on that machine.

Where this version cannot run, or where the package manager left out the package of the platform, every command and every hook of ari ends with exit code 1 and one line that says why.

### Steps

1. Update the package: `npm install -g @r5n/ariadne@latest`, or let `ari update --apply` do it, which then also asks to renew the hooks that `ari install --scope user` wrote. Do not leave optional dependencies out (`--omit=optional`, `--no-optional`): the program is one of them.
2. Run `ari doctor`, in a repository that uses ari. It warns when another version comes first on your `PATH`, which the hooks would start instead of this one, and names the fix for everything that it finds.
3. If you linked `dist/cli.js` onto your `PATH` or start it from a script, use the command `ari` instead. The file is still there, but only for a run that started before the update.
4. Update every machine that works on the repository when it suits you. Both versions read what the other wrote and respect each other's locks, so a colleague or a pipeline can stay on 0.18 for a while, and you can go back with `npm install -g @r5n/ariadne@0.18`.

An `ari run` or `ari run --watch` that is going on during the update goes on. Its next worker is already the new version.

### What else is different

- Bun is not needed any more, neither to install Ariadne nor to run it. git is.
- The update check asks the registry with `curl`. Without it ari works as before and says that the newest release is unknown.
- Text output is plain: a failure begins with `error:`, its advice with `hint:`. Scripts that read text should use `--json`.
- Questions, menus and the memory browser are drawn on stderr, so they need a terminal there too.
- A JSON document of a failure always has the member `hint`, which is `null` when there is no advice.
- A signal lets ari clean up first and then ends it with 129, 130 or 143. A command that it started gets two seconds to end.
- A file that is not UTF-8 is refused instead of being written back with replaced characters.
- `ari approve <id> --answer` keeps the question together with the answer in the project's knowledge.

## Different versions on one repository

An ari refuses a configuration, contract, pack or record with a key that it does not know. So before you use one of these keys, update every copy of ari that reads the repository: on people's machines, in CI and where runs are started.

| Key | Needs |
| --- | --- |
| `run` in `.ari/config.json`, with `run.usage` and `run.workers`; a note that an agent wrote inside a run | 0.9 or later |
| `run.notify` and `run.watchIntervalSeconds`; `priority` and `labels` in a contract | 0.10 or later |
| `decisions` in `.ari/config.json` and the signatures that it brings; `review.timeoutSeconds` | 0.11 or later |

Editors check and complete `.ari/config.json` with the JSON schema that `$schema` names. `ari install` writes that key into a new configuration only. To have it in an older one, add `"$schema": "https://raw.githubusercontent.com/r5n-labs/clis/refs/heads/develop/pkg/ariadne/schema.json"`; every ari accepts it, and trust and recorded gates stay valid.

A contract of a done task cannot change, so there is no way back once a done task holds `priority` or `labels`. Runs keep state in the git directory as well, which 0.10 and 0.11 cannot always read when a later version wrote it, so resume a run with the version that started it or a later one.

With `review.argus`, use argus 0.7 or later. An ari before 0.8 starts `argus check`, which argus no longer has.

## From 0.11 or earlier

The `pre-push` hook no longer runs the checks of your tasks. Plain `ari verify` starts no command since 0.12 and lists those gates as attested (`not re-run before the push; ari verify --base <ref> re-runs it`). A push is quick, and a branch whose checks fail passes the hook, so run `ari verify --base <ref>` [in CI](setup.md#ci). To run the checks at push time again, put `ari verify --base origin/main` in the hook, with a branch that every clone has.

## From 0.7 to 0.8

ari 0.8 dropped the MCP server (`ari mcp`), the skills (`ari skills`) and `ari setup`, and merged the other commands into fewer ones. Every removed path exits 2 with `RetiredCommand` and the command that replaces it ([Retired commands](reference.md#retired-commands)), so a broken script says what to type. The JSON documents are the old ones, apart from the `commands` of `ari next --json`, the document of `--config --revoke` and the fields `next`, `resume`, `agents` and `gitHooks` of the install report.

| 0.7 | 0.8 |
| --- | --- |
| `ari list [--status <list>]`, `ari show <id>` | `ari task [--status <list>]`, `ari task <id>` |
| `ari new <title> [--pack] [--scope]` | `ari task --new <title> [--pack] [--scope]` |
| `ari ready <id>`, `ari start <id>` | `ari task <id> --ready`, `ari task <id> --start` (which readies a draft first) |
| `ari block <id> --reason <question>` | `ari task <id> --block <question>` |
| `ari resolve <id> --answer <text>` | `ari approve <id> --answer <text>` |
| `ari amend <id> --reason <text> [--onto <ref>]` | `ari approve <id> --contract --reason <text> [--onto <ref>]` |
| `ari trust [--yes \| --revoke]` | `ari approve --config [--yes \| --revoke]` |
| `ari knowledge list`, `show <id>`, `search <words>` | `ari memory`, `ari memory <id>`, `ari memory --search <words>` |
| `ari knowledge archive <id>`, `restore <id>` | `ari memory <id> --archive`, `ari memory <id> --unarchive` |
| `ari snapshot`, `snapshot list`, `snapshot show <id>` | `ari memory --snapshot`, `ari memory --snapshots`, `ari memory --snapshots <id>` |
| `ari snapshot restore <id>` | `ari memory --restore <id>` (people only) |
| `ari sleep [...]` | `ari memory --sleep [...]`, with the same options |
| `ari replay [--since <ref>]` | `ari verify --replay [--since <ref>]` |
| `ari init [--pack] [--agents <list>] [--git-hooks]` | `ari install [--pack] [--agent <list> --hooks] [--git-hooks]` |
| `ari install --init ...` | `ari install ...`; it sets ari up whenever `.ari/` or the block is missing |
| `ari hooks install\|uninstall --agent <name>` | `ari install\|uninstall --agent <name> --hooks` (git: `--git-hooks`) |
| `ari hooks list`, `ari agents detect` | `ari install --dry-run --json`, whose `agents` and `gitHooks` fields list them |

1. Update the package as above. Every command keeps working on the state of 0.7; `ari doctor`, `ari install` and bare `ari` name leftover MCP entries and skills.
2. In each repository, run `ari install` to refresh the `AGENTS.md` block. Where ari's Claude Code hooks are installed, run `ari install --agent claude --hooks` as well: it keeps the hook entries as they are and adds `"autoMemoryEnabled": false` to `.claude/settings.json`. Bare `ari` suggests it while the key is missing. Run both between stages, because these files are part of an approval's tree hash.
3. Run `ari uninstall --mcp --skills --yes` in each repository and `ari uninstall --mcp --skills --scope user --yes` once. For your own account `--skills` also removes the skill of today's ari, so run `ari install --scope user` afterwards if you use it. A Claude Code server that you added by hand, as 0.7 asked Claude Code users to do, goes with `claude mcp remove --scope user ari` (or `--scope local` in the project where it was added); `ari doctor` and `ari install` name it, and ari never edits Claude Code's state file.
4. Scripts and agents that used the MCP tools use the commands in [the table of tools](reference.md#integrations) with `--json`. Each prints the document that the tool of the same name returned, and `ari check` and `ari done` exit 1 where a tool reported an error. CI lines that pass `ari install --init` drop `--init`. People who used `ari setup` follow [Tuning ari to a repository](reference.md#tuning-ari-to-a-repository).
5. Installed agent hooks and git hooks keep working without a new install, because `ari hook` and `ari scope` keep their names. Project packs in `.ari/packs/` whose instructions name the old commands keep their text; update them by hand.
6. Claude Code's existing `MEMORY.md` under `~/.claude/projects/<project>/memory/` stays on disk but no longer loads. [Import it](memory.md#importing-claude-codes-memory) to keep what matters, with private facts in local knowledge.
