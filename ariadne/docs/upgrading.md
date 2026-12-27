# Upgrading

[Ariadne](../README.md) / Upgrading

## From 0.18 to 0.19

From this version on Ariadne is a native program instead of a script that Bun runs. Commands, options, `_tag`s, JSON documents, exit codes, the files in `.ari/` and `~/.ari/`, and the hooks that ari installed stay the same. [Changes from the TypeScript Ariadne](changes-from-ts.md) lists every exception.

### Platforms

| Platform | Ariadne |
| --- | --- |
| macOS 15 or later on Apple silicon; Linux on x64 and arm64 with glibc 2.36 or later, on arm64 with a CPU from Armv8.2 on that has the dot product instructions | this version |
| Windows, Intel Macs, an older macOS, musl-based Linux such as Alpine, Linux with an older glibc or an older arm64 CPU | stay on 0.18 |

On a platform of the second row, name the version when you install: `bun add -g @r5n/ariadne@0.18` or `npm install -g @r5n/ariadne@0.18`. It needs Bun, as before, and gets no further releases. Turn its update notice off there with `ari update --notify off`, and do not run `ari update --apply`: both would lead to a version that does not run on that machine. In a pipeline that runs in Alpine, pin 0.18 or use an image with glibc.

Where this version cannot run, or where the package manager left out the package of the platform, every command and every hook of ari ends with exit code 1 and one line that says why.

### Steps

1. Update the package: `bun add -g @r5n/ariadne@latest` or `npm install -g @r5n/ariadne@latest`, or let `ari update --apply` do it, which then also asks to renew the hooks that `ari install --scope user` wrote. Do not leave optional dependencies out (`--omit=optional`, `--no-optional`): the program is one of them.
2. Run `ari doctor`, in a repository that uses ari. It warns when another version comes first on your `PATH`, which the hooks would start instead of this one, and names the fix for everything that it finds.
3. If you linked `dist/cli.js` onto your `PATH` or start it from a script, use the command `ari` instead. The file is still there, but only for a run that started before the update.
4. Update every machine that works on the repository when it suits you. Both versions read what the other wrote and respect each other's locks, so a colleague or a pipeline can stay on 0.18 for a while, and you can go back with `bun add -g @r5n/ariadne@0.18`.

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

## From 0.7 to 0.8

See [Migrating from 0.7](https://github.com/r5n-labs/clis/blob/develop/packages/ariadne/README.md#migrating-from-07).
