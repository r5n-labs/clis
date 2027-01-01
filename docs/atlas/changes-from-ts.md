# Changes from the TypeScript Atlas

Atlas 0.8 and earlier were written in TypeScript and ran on Bun. Since 0.9 Atlas is a native binary written in Blood. It reads the same configs and has the same commands, `_tag`s, messages and JSON documents, unless a point below says otherwise. No config has to be changed.

## Platforms

- There are binaries for macOS on arm64 and for Linux with glibc on x64 and arm64; the [README](../../pkg/atlas/README.md#install) names the versions. 0.8 ran wherever Bun does.
- On Windows, Intel Macs and musl-based Linux such as Alpine only the old line is left. Install it with `npm install -g @r5n/atlas@0.8`; it needs Bun and gets no further releases.
- Atlas needs neither Bun nor Node, and no flags of Bun to keep `.env` files out: the binary reads none.

## Command line

- The interactive menu is gone: `-i` and `--interactive` are unknown options.
- `-V` prints the version; `-v` is no longer accepted.
- `--version` prints `atlas <version>`, not `ATLAS <version>`, and `--version --json` has no `bin` key.
- `atlas completions <bash|zsh|fish>` prints a static completion script, so Tab does not start Atlas; 0.8 had no completion command.
- `atlas help <command>` is gone: use `atlas <command> --help`. The help and usage texts have the form that Blood's `std.cli` gives them.
- A repeated boolean flag, such as `-f -f`, is accepted.
- `--cwd` resolves symbolic links, as `cd` does: `atlas profiles --cwd link` uses the configs above the link's target, and `atlas run --cwd link` starts the command in the same directory as before.
- Text output has no colour, except that a terminal shows `error:` in red and dims the hint of a failure. `NO_COLOR` and `TERM=dumb` turn that off.
- Every expected failure carries a specific `_tag`; nothing uses the generic `Exit` any more. The [reference](reference.md#error-tags) lists them.
- `atlas check` is new: it reports every problem of a profile resolution without writing a file or running a program.

## Configuration and environment

- `HOME` must be set; 0.8 fell back to the password database.
- A new config names its editor schema in `$schema` as the first key, which `atlas init` writes; [schema.json](../../pkg/atlas/schema.json) describes the configuration. 0.8 had no schema.
- The hint for an unknown key also names the running version and the update, because a newer Atlas may have written the config.
- Former prototype names such as `constructor` and `__proto__` are ordinary profile names.
- A project config that cannot be inspected, such as an unreadable `.atlas` or a `config.json` link loop, fails with `AtlasUntrustedConfig` instead of being skipped for an ancestor or the global config. A dangling `config.json` link still counts as no config.
- A global config that cannot be inspected fails with `AtlasReadFailed` instead of being skipped.

## `atlas run`

- With a profile that sets `PATH`, the command is found on that `PATH` and sees the full path as `$0`.
- Atlas checks for signals every 10 ms while the command runs, instead of reacting at once.
- Environment variables that are not UTF-8 do not reach the command. Where `/bin/sh` is `dash`, as on Debian and Ubuntu, neither do variables whose names contain characters such as `.`, `-` or `/`.
