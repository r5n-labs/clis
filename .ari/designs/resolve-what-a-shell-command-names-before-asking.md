# Resolve what a shell command names before asking a person

## Problem

The `before-shell` hook has four rules. Rule 3 asks a person when a command holds a write that rule 2 could not resolve (an unresolved writer) and the command text mentions `.ari` or a locked file. Today the mention test is `STATE_MENTION = /(?<![\w-])\.ari(?![\w.-])/` over the whole command text: heredoc bodies, quoted strings, sed scripts, paths into other directories and comments all count. In `shell-policy.ts`, `mentioned()` returns `.ari` as soon as any governing project of the working directory has an active task or a fault and the regex matches anywhere.

One unattended workflow run in this repository (12 agents, about 24 hours, four worktrees) raised about 40 prompts this way. By writer they were `python3` 22, `>` 13, `mkdir` 2, and one each for `sed`, `cp` and `bun`, and none of them wrote ari's state. The commands fell into five kinds:

1. Reads of records or the configuration through an interpreter: `python3 -c "import json; c=json.load(open('.ari/config.json')); ..."`, or a `python3 - <<'EOF'` heredoc that globs `.ari/tasks/*.json`.
2. Probe tests written into a scratch directory: `S=/private/tmp/.../memrev-f4f2 && cat > $S/agents.test.ts <<'EOF' ... EOF`, whose body names `.ari/knowledge/...` and template literals such as `` `.ari/tasks/${id}.json` `` as data.
3. Fixture repositories in a scratch directory: `S=$(mktemp -d .../gitexp-XXXX) && cd $S && git init -q r && cd r && mkdir -p .ari/tasks && echo '{"a":1}' > .ari/tasks/x.json`.
4. Edits of the active task's design through a python heredoc (`p='.ari/designs/<id>.md'; ...`), a path that agents may write.
5. `sed -i` on a scratch test file whose expression names `.ari/knowledge/`.

In an interactive session each prompt goes to a person. In a headless `claude -p` session, which is what `ari run` starts, the prompt is refused ("This non-interactive run cannot ask the user for permission") and the agent loses the command. Claude Code gives an ask's reason to the person who is asked, not to the model, so the advice in the reason never reaches a headless agent either. The hook is best-effort feedback, not a security boundary: `ari verify` and the gates decide. So a narrower rule 3 costs little protection, and the current one makes unattended runs stall.

## Context

What exists and must be respected:

- `services/hooks/shell-policy.ts` `shellDecision(projects, command, cwd)`. Rule 1 (`forbiddenReason(everyCommand(command))`) denies the people-only commands, `git commit --no-verify` and `core.hooksPath`, also inside quotes, substitutions and here-documents. Rule 2 (`writeProblems` over `shellSteps(...).targets`) denies resolved writes to protected paths. Rule 3 (`unresolvedWriter` + `mentioned`) asks. Rule 4 allows. `home` is `governing(cwd) ∪ governing(directory)`, and `guarded` is the home projects with a fault or an active task. `SHELL` and `INTERPRETER` are private patterns of this file.
- `services/hooks/shell-words.ts` `shellCommands(text)` is the tokeniser. `ShellCommand = { before, words, inputs, outputs, literal }`. Heredoc bodies and here-string words land in `inputs`, attached to the command that is current at the newline, not to the command that holds `<<`: in `cat <<'EOF' | python3` the body lands on `python3`, and in `cat > $S/x.test.ts <<'EOF' && bun test $S/x.test.ts` on `bun`. `$(` tokenises as a word ending in `$` followed by a `(` separator, so unquoted substitutions are flattened into separate commands. An empty command (as between `)` and `&&`) is dropped, which loses its separator. `"$(…)"` inside double quotes stays one word, and `isFixed` accepts the `"$(cat <<'EOF' … EOF)"` message form as literal. `everyCommand` recurses into words and inputs that contain whitespace.
- After a split at `WORD_BREAK` (`/[\s'"`;&|()<>=,]+/`), a path whose prefix is a substitution loses that prefix: `"$(git rev-parse --show-toplevel)/.ari"` gives the token `/.ari`, `` "`pwd`/.ari/config.json" `` gives `/.ari/config.json`, and `` `${process.cwd()}/.ari/tasks/x.json` `` gives `}/.ari/tasks/x.json`. These are the usual ways to write an absolute path to the repository root.
- `services/hooks/shell-writes.ts` `shellSteps` follows only a leading chain of literal `cd` commands. It also holds `READERS` (`ari ariadne cat cd diff echo egrep file gh grep head jq ls popd printf pushd rg tail test wc`), `GIT_READERS`, `ASSIGNMENT`, `simpleWords`, `operands`, `TRANSFER_VALUES`, `TARGET_DIRECTORY`, and the sed option handling (`SED_SCRIPT`, `SED_VALUES`, `BACKUP_SUFFIX`, `inPlaceFiles`).
- `services/hooks/write-policy.ts`: `AGENT_WRITABLE_ARI = [".ari/tasks/*.md", ".ari/designs/**"]`, `ANY_FILE`, and the private `protectedProblem`, which gives "`<file>` is written only by ari; use ari commands instead of editing it" and "`<file>` is locked by task "`<id>`" and must stay unchanged". `.ari/designs/**` does not match `.ari/designs` itself, so the bare directory counts as protected.
- `services/hooks/projects.ts`: `ProjectFinder.governing(path)` (cached, works on missing paths), `canonicalPath`, `inside(root, path)`, `isDirectory`.
- `services/hooks/session-start.ts`: `SESSION_RULES` (four rules) and `UNATTENDED_SESSION_RULES` (five rules), chosen by `sessionRules()`. `tests/helpers/session-text.ts` pins the first list and `tests/cli/run-unattended.test.ts` pins the second inline.
- `services/run-marker.ts` `insideRun()` reads `ARI_RUN`, which `ari run` sets for every task agent and so for the hooks its agent starts. `services/runner.ts` runs checks with `{ ...process.env }`, so a `bun test` started by an agent's `ari check` inside a run sees `ARI_RUN` too. `tests/helpers/cli.ts` already drops `ARI_RUN` for spawned commands; the root `test-setup.ts` preload does not, and `tests/hooks/shell.test.ts` and `projects.test.ts` call `evaluateHook` in the test process.
- Locked ask cases that depend on details: `tests/hooks/shell.test.ts` asks for `echo x < src/locked.ts > /dev/stdin`, `echo x 3< src/locked.ts > /dev/fd/3` and `echo x < src/locked.ts > /proc/self/fd/0`, where the locked file is only a `<` input of a reading command, and for `cp -t src docs/locked.ts src/locked.ts`, where it is a source operand.
- `tests/cli/command-drift.test.ts` (locked) lists `src/services/hooks/shell-policy.ts` as the reviewed place of the legacy texts `ari hooks uninstall` and `ari <x>`. So rule 1 and `legacyReason` stay in that file.
- `packages/ariadne/AGENTS.md`: "`services/hooks/shell-*.ts` judges only literal commands and must not grow into a shell interpreter; `docs/design.md` lists what it does not analyse."
- No test pins the text "which ari protects" (`rg -l "which ari protects" packages/ariadne/tests` finds nothing). Every ask case in `tests/hooks/shell.test.ts` names real state or a locked file, so none of them pins a false positive. All of them stay locked.
- The active task `harden-model-names-the-review-copy-and-the` does not touch `services/hooks/`. This task depends on it only to keep the branch's order.

Knowledge entries consulted:

- the-agent-shell-hook-refuses-every: rule 1 refuses people-only words even inside heredocs and stdin scripts, and that must stay true after heredoc bodies move to their own list.
- ari-covers-the-run-loop-task: unattended runs are a core use. A prompt that a headless agent cannot answer is a lost command, which is the cost this task removes.
- no-source-or-test-file-may: no file may pass 1000 lines. `shell-policy.ts`, `shell-words.ts` and `shell-writes.ts` are 140 to 174 lines today, so the new logic goes into new modules.
- spend-agents-last-run-bun-check: verify with focused hook-level tests and `bun check` before any agent review.
- the-design-gate-checks-structure-only: the design gate checks structure only, so the decision below spells out every rule and example to make review meaningful.

## Options

**A. Keep the regex and exempt patterns.** Skip heredoc bodies and sed scripts when matching `STATE_MENTION`. Cost: small, but kind 3 still asks, because `.ari/tasks/x.json` after `cd $S` matches. Kind 4 still asks too, because `.ari/designs/...` matches. A regex cannot tell the governed repository from a fixture.

**B. Resolve each name, with place and name tracking for rule 3 only.** Split the counted text into tokens. Resolve every token with a `.ari` segment against the directories that the command may run in, and count it only when it lands on protected state of a project with an active task or a fault. Track those directories through literal `cd`, `pushd` and `popd`, subshells, `$PWD`, and names assigned a literal or a `mktemp` path in the same line, keeping both the old and the new directory when a move may not have happened. Treat the arguments and here-documents of reading commands, the sources of a plain `cp`, and plain sed `s` scripts, as data, unless the same line runs what they produce. Fall back to the conservative reading (resolve against each guarded home project's root) when a prefix is not a plain path, the directory is unknown, or code may build its own base. Cost: two new modules of about 200 to 300 lines and a small tokeniser change. The hook still reads text: it follows a fixed list of directory and assignment forms and never evaluates anything. All five kinds are handled, and every current ask case keeps asking.

**C. Never ask, deny or allow only.** Drop rule 3 and rely on `ari verify`. Cost: no prompts at all, but an agent that writes `.ari/tasks/<id>.json` through `python3 -c` by accident learns it only at `ari done` or in CI, after the record is corrupt. The brief requires that case to keep asking.

**D. Treat kind 1 as allowed by recognising read-only interpreter code.** Cost: that means reading Python or JavaScript for `open(..., 'w')`, `writeFileSync` and the like. That is an interpreter of other languages, and wrong in both directions. Rejected for kind 1 and for every interpreter.

## Decision

Option B. It is the only option that allows kinds 2 to 5 while the must-ask and must-deny cases keep their decisions. It also keeps the hook a text reader: every new rule applies to literal tokens and a closed list of forms, and anything else falls back to the conservative reading. Rules 1, 2 and 4 do not change. Inside an unattended run, rule 3 denies instead of asking, with the same reason.

**Kind 1 keeps asking.** The hook cannot tell a read from a write in interpreter code without interpreting it (option D), and a glob such as `.ari/tasks/*.json` matches the records. `cat .ari/tasks/<id>.json | python3 -c "…json.load(sys.stdin)…"` asks for the same reason: the reader's output feeds an interpreter. Instead the reason and a new session-start line point to `ari task <id> --json`, `ari next --json`, `ari context`, `cat` and `jq`, which need no prompt. Kind 1 therefore costs one redirected command, not a lost one.

### 1. Tokeniser (`shell-words.ts`)

- `ShellCommand` gains `documents: string[]`, `separators: string[]` and `expanded: string[]`.
- `documents` holds heredoc bodies and here-string words. `inputs` keeps only `<` file operands. `<<<` ends the word into `documents` (`endWord(input === "<<<" ? "documents" : "inputs")`).
- A heredoc body is attached to the command that holds its `<<`. `Heredoc` gains `command: ShellCommand` and `quoted: boolean` (its delimiter word held `'`, `"` or `\`). At the newline the body goes to `heredoc.command.documents`. `endCommand` keeps a command that has words, inputs, outputs, documents or a pending heredoc. So `<<'EOF' | bash` keeps its body, and rule 1 still sees it.
- `separators` lists every separator since the previous kept command, in order. When `endCommand` drops an empty command, the next command starts with `separators: [...dropped.separators, separator]`. `before` stays the last separator, so `shell-writes.ts` and every current reader of `before` behave as today. Example: `S=$(mktemp -d /t/x-XXXX) && cd $S` gives `[S=$] {sep: []}`, `[mktemp -d /t/x-XXXX] {sep: ["("]}`, `[cd $S] {sep: [")", "&&"], before: "&&"}`.
- `expanded` lists each word, `<` or `>` operand, here-string word and heredoc body of the command in which the shell runs a command substitution:
  - a word with a double-quoted part that `isFixed` rejects and that holds `$(` or a backtick, such as `"$(date)"` or `"$(python3 -c …)"`. The `"$(cat <<'EOF' … EOF)"` message form, which `isFixed` accepts, and a backtick inside single quotes are not live and are not listed;
  - the body of a heredoc whose delimiter is not quoted, when it holds `$(` or a backtick that no backslash escapes.

  An unquoted `$(` or backtick needs no entry: the tokeniser already splits it into commands of their own, which §3 places in a frame and §4 always counts.
- `everyCommand` recurses into words, inputs and documents that contain whitespace, so rule 1 sees the same text as today.
- `SHELL` and `INTERPRETER` move here from `shell-policy.ts` as exports, so the policy and the mention modules share them.

### 2. Readers, sed scripts and copies (`shell-writes.ts`)

- New export `isReader(command: ShellCommand): boolean`. It is true when `simpleWords(command)[0]` is:
  - in `READERS`, except `cd`, `pushd` and `popd`: a directory command is never data, because §3 reads its operand;
  - `git` with `gitCall(args)?.subcommand` in `GIT_READERS`;
  - `sed` without `-i`, `--in-place`, `-f` or `--file`, whose every script from `sedScripts` matches `SED_SUBSTITUTION` (§4) or `SED_PRINT`:

    ```ts
    const SED_ADDRESS = String.raw`(?:\d+|\$|\/(?:[^\\\/\n]|\\.)*\/)`;
    const SED_PRINT = new RegExp(`^(?:${SED_ADDRESS}(?:,${SED_ADDRESS})?)?[pd=]$`);
    ```

    So `sed -n '1,40p' f` and `sed -n '/x/p' f` read, while a script with `w`, `W`, `e`, `r` or several commands does not;
  - `find` without any of `-delete`, `-exec`, `-execdir`, `-ok`, `-okdir`, `-fprint`, `-fprint0`, `-fprintf` and `-fls`.
- New export `sedScripts(args: readonly string[]): string[]` returns the script words of a sed argument list:
  - the value after each `-e` (also inside a cluster such as `-Ee`) or `--expression`, and the text after `--expression=`;
  - when no argument matches `SED_SCRIPT`, the first operand that `operands(args, SED_VALUES)` returns after a leading `BACKUP_SUFFIX` word is removed, exactly as `inPlaceFiles` finds it.
  - A `-f` file is not a script word and stays counted.
- New export `copySources(args: readonly string[]): string[]` returns the source operands of a `cp` without `-t` or `--target-directory` (`TARGET_DIRECTORY`): every operand that `operands(args, TRANSFER_VALUES)` returns except the last. With `-t` it returns nothing, because the sources then name the files written: `cp -t src docs/locked.ts` writes `src/locked.ts`. `ln` and `mv` have no sources in this sense: a link made on the line can be written through later, and `mv` removes its sources.
- `shellSteps`, `shellStep` and the write rules do not change.

### 3. Places and names (`shell-places.ts`, new)

```ts
export type Place = { directories: readonly string[]; unknown: boolean };
export type Placed = { command: ShellCommand; place: Place; nested: boolean; names: ReadonlyMap<string, string> };
export function placeCommands(commands: readonly ShellCommand[], context: { cwd: string; roots: readonly string[] }): Placed[];
export function expandNames(text: string, placed: Placed): string;
```

A place lists the absolute directories that a command may run in. `unknown` says that it may also run in one that ari cannot name. The first place is `{ directories: [cwd], unknown: false }`, with no previous place (`cd -` target) and an empty `pushd` stack. `roots` are the roots of the guarded home projects, which the dynamic operands below need.

**Separators.** Before each command, its `separators` are applied in order:

- `(`, `<(` and `>(` push a frame (place, previous place, pushd stack, names and any unsettled move);
- `)` pops one frame, or does nothing when none is open;
- a backtick pushes a frame when no backtick frame is open, and otherwise pops it.

`nested` is true while any frame is open.

**Directory commands.** After a command is placed, its effect applies when `simpleWords(command)[0]` is `cd`, `pushd` or `popd`. The target place is:

- for `cd`, after the options `-L`, `-P`, `-e` and `-@`:
  - `-`: the previous place, and an unknown place with no directories when there is none;
  - an operand that is literal after `expandNames` (no `$`, backtick, `*`, `?`, `[` or `{`, and no leading `~`): `resolve(directory, operand)` for each directory of the place. When the place is `unknown`, only an absolute operand clears `unknown`;
  - a dynamic operand: an unknown place with no directories, plus `join(root, <operand from its .ari segment on>)` for each root of `roots` when one of the operand's `/` segments is `.ari`. So `cd "$(git rev-parse --show-toplevel)/.ari/tasks"` gives `<root>/.ari/tasks`, which §4 checks as a place;
  - no operand: an unknown place with no directories;
- for `pushd <dir>`: the same, and the old place is pushed. `pushd` without an operand, or with `+n` or `-n`, gives an unknown place with no directories;
- for `popd` without operands: the top of the stack, which is popped; an empty stack, or any operand, gives an unknown place with no directories;
- `cd "$(mktemp …)"` and the flattened `cd $(mktemp …)`: the mktemp place (below).

The previous place becomes the old place.

**Certain and unsettled moves.** A move is certain for the later commands that are joined to the directory command by `&&` alone (their separators hold only `&&`, `(` and `)`), because they run only when it succeeded. The first later command of the same frame whose separators hold anything else settles the move:

- The move stays certain when the directory command was unconditional and its target exists. Unconditional means three things. Its separators hold none of `&&`, `||`, `|` and `|&`. Its first word is the directory command itself, not `then`, `do`, `else`, `if`, `while`, `!` or another prefix. The next command's separators hold no pipe (`|`, `|&`) and no background `&`; `&&` and `||` are separators of their own and do not count as either. The target exists when it is a single known directory for which `isDirectory` holds at hook time.
- Otherwise the place becomes the union of the old and the target place: the directories of both, and `unknown` when either was.

So `test -d /x && cd /x; python3 …`, `if …; then cd /x; fi; …`, `cd /missing || true; …` and a `cd` inside a pipeline read later names against both places. `cd "$S" && …`, `cd /existing; …` and `cd /existing || exit 1; …` move. Kind 3 and every AC-1 case join their commands with `&&`.

**Names.** These forms record a name:

- A command whose words are all assignments, optionally after `export`, records each `NAME=value`.
- A literal value is recorded as written, relative or absolute. It is literal when it holds no `$`, backtick, `*`, `?`, `[` or `{` and does not start with `~`. Examples: `S=/private/tmp/x`, `D=src`, and `R='/tmp/f'`.
- The value `$(mktemp …)` (one word, from double quotes) records the mktemp place.
- The flattened forms record the mktemp place too:
  - a last word `NAME=$`, then a command whose separators are exactly `["("]` and whose program is `mktemp`, then a command whose separators start with `)` (or no further command);
  - a last word `NAME=`, then a command whose separators are exactly `` ["`"] `` and whose program is `mktemp`, then a command whose separators start with a backtick.
- `NAME+=…` and any other value forget `NAME`.
- Assignments in front of a program (`FOO=1 cmd`) change nothing.
- Names live in the frame, so a subshell's names are dropped when it closes.

**mktemp place.** Read from the mktemp words after `expandNames`:

- Allowed options: `-d`, `-q`, `-u` and clusters of them, `--directory`, `--quiet`, `--dry-run`, `--suffix=…`, `-t`, `-p <dir>`, `--tmpdir` and `--tmpdir=<dir>`, plus at most one template operand.
- Anything else, or a word that is still dynamic, gives an unknown place with no directories.
- The template defaults to `tmp.XXXXXXXXXX` and keeps its `X`s.
- The directory is:
  - `<dir>` from `-p` or `--tmpdir=`, resolved against each directory of the place;
  - `os.tmpdir()` for `-t`, a bare `--tmpdir`, or no template;
  - otherwise each directory of the place.
- The mktemp place is `resolve(directory, template)` (with `-t`, `join(os.tmpdir(), basename(template))`). It lies in the directory where mktemp creates the real one, so `governing()` sees the same projects. Example: `mktemp -d /tmp/gitexp-XXXX` gives `/tmp/gitexp-XXXX`.

**Expansion.** `expandNames` replaces `$NAME` and `${NAME}` for recorded names. It replaces `$PWD` and `${PWD}` with the place's directory when the place has exactly one directory and is not `unknown`. Every other `$…` stays as written, and so marks its token as dynamic.

### 4. Mentions (`shell-mentions.ts`, new)

```ts
export type Mention = { kind: "state" | "locked"; path: string; task: string | null };
export async function mentionOf(
  projects: ProjectFinder,
  commands: readonly ShellCommand[],
  context: { cwd: string; directory: string; guarded: readonly Project[] },
): Promise<Mention | null>;
```

**Counted text.** For each placed command:

- Its outputs, its `<` inputs and every entry of `expanded` always count. So the three locked stream and descriptor cases still name `src/locked.ts`.
- A directory command counts nothing more: its operand sets the place (§3).
- A data command counts nothing more. A command is a data command when `isReader(command)` holds, it is not `nested`, its output is not piped onward, and it does not feed a script (both below).
- `tee` under the same three conditions counts its words, which name the files it writes, but not its documents.
- A `cp` without `-t` counts every word except `copySources(args)`. So `mkdir -p $S/r/.ari && cp .ari/config.json $S/r/.ari/` reads the configuration as data and counts only the destination.
- Every other command counts its words and its documents, with one exception: a sed script from `sedScripts` that matches `SED_SUBSTITUTION`:

  ```ts
  const SED_SUBSTITUTION = /^s([^\\\n])(?:(?!\1)[^\\\n]|\\.)*\1(?:(?!\1)[^\\\n]|\\.)*\1[gpIiMm\d]*$/;
  ```

  That is a single `s` command whose only flags are `g`, `p`, `I`, `i`, `M`, `m` or digits. Examples: `s#.ari/knowledge/#x#` and `s/\.ari\/x/y/g` are data. `s/.*/rm -rf .ari/e`, `s/a/b/w .ari/tasks/x.json` and `1d;s/a/b/` are counted.

*Piped onward.* Walk forward while the next command's separators hold `|`, `|&` or `>(`, and skip readers and `tee`. The output is piped onward when the walk stops at any other program. So `git ls-files .ari | tee >(xargs rm)` counts `.ari`.

*Feeds a script.* A later command on the same line names one of the command's outputs, as the same text after `expandNames` or as the same path once both are resolved against their places, in one of these roles:

- its program word;
- the first operand of a shell or an interpreter. For `bun` and `deno` whose first operand is `run`, the operand after `run`;
- the operand of `source` or `.`;
- the value of `xargs -a`, `--arg-file` or `--arg-file=`;
- a `<` input of any command, as in `xargs rm < $L` and `while read f; do …; done < $L`.

`bun test <file>` is not in the list: a probe test reaches its fixtures through the test helpers, which is kind 2, and `ari verify` catches a test that writes the real records.

*Code.* Counted text is code when it belongs to a shell or an interpreter (`SHELL`, `INTERPRETER`) or `eval`, or to a reader whose output is piped onward into one of them or that feeds a script.

**Tokens.** Each counted text goes through `expandNames` and is split at `WORD_BREAK`; empty tokens are dropped. A token is *glued* to a substitution when the break characters right before it in its text end with `)` or a backtick, as in `$(pwd)/.ari`, `` `git rev-parse --show-toplevel`/.ari `` and `$(dirname $0)/../.ari`.

**State candidates.** A token is a state candidate when one of its `/` segments equals `.ari`, ignoring case. Its readings are:

- `resolve(directory, token)` for each directory of the place;
- the conservative reading, `join(root, <token from the .ari segment on>)` for each guarded home project root, when any of these holds:
  - The prefix before the segment is not a plain path. A plain prefix is empty, or one or more segments of letters, digits, `_`, `.`, `@` and `-`, each followed by `/`, with an optional leading `/`: `PLAIN_PREFIX = /^(?:\/?(?:[\w.@-]+\/)+)?$/`. So `/` alone, which is what remains of `$(…)/.ari`, `` `…`/.ari `` and `r+'/.ari'`, is not plain, nor are `}/` (from `${process.cwd()}/.ari`), `%s/`, `$OUT/`, `{root}/`, `~/x/` and `*/`. A real `/.ari` at the filesystem root never belongs to a project, so this adds no prompt that a project could need.
  - The token is glued to a substitution.
  - The token is relative and the place is `unknown`.
  - The text is code, the prefix is empty or `./`, and a directory of the place lies inside a guarded home project. Code builds its own base, so `os.path.join(root, '.ari', 'tasks')`, `Path(root) / '.ari'` and `bash -c 'cd "$(git rev-parse --show-toplevel)" && rm .ari/tasks/x.json'` count when they run from `src`. Code run in a place outside every guarded home project, as in `cd $R && python3 -c "open('.ari/tasks/x.json','w')"` with `R` a scratch fixture, reads only against its place.
- For every reading, and for every project in `await projects.governing(path)` that has a fault or an active task, let `file = inside(project.root, canonicalPath(path))`. This includes projects outside `home`, so an absolute path into another repository with an active task counts from anywhere.
- When `file` holds `*`, `?` or `[`, it is a mention unless the text before the first such character starts with `.ari/designs/`, or the whole file matches `/^\.ari\/tasks\/[^/]*\.md$/i`. Examples: `.ari/tasks/*.json`, `.ari/*` and `.ari/**/*.md` are mentions. `.ari/tasks/*.md` and `.ari/designs/*.md` are not.
- Otherwise it is a mention when `protects(file) || protects(file.toLowerCase())`, where `protects(f)` is `isProtectedState(f) && isProtectedState(join(f, ANY_FILE))`. The second test leaves out the directory `.ari/designs`, which agents may fill. Examples:
  - `.ari`, `.ari/tasks`, `.ari/config.json`, `.ari/tasks/<id>.json` and `.ari/knowledge/x.md` are mentions;
  - `.ari/designs`, `.ari/designs/<id>.md` and `.ari/tasks/<id>.md` are not, so `os.path.join('.ari/designs', name)` is allowed;
  - `tmp/r/.ari/tasks/x.json` is not, because a nested fixture is not the project's own `.ari`.

**Place candidates.** For a counted command, each directory of its place is checked. It is a mention when `isProtectedState(join(file, ANY_FILE))` holds for a guarded project that governs it. So `cd .ari/tasks && python3 -c "open('x.json','w')"` asks, and a place under `.ari/designs/` does not. When a directory lies inside a guarded project's `.ari` directory (`isAriPath(file)`), every relative token without `$`, a backtick, `*`, `?`, `[` or `{` is also resolved against it, and it is a mention when `protects` holds. So `cd .ari/designs && python3 -c "open('../tasks/x.json','w')"` names `.ari/tasks/x.json`.

**Locked candidates.** These keep the 0.10 rule on the new counted, expanded tokens. For each guarded home project with an active task:

- a token whose `baseName` equals the base name of a key of `record.lockHashes` is resolved against `root`, each directory of the place, `cwd` and `directory`;
- the first result whose `inside(root, canonicalPath(...))` is a locked file is a mention.

The rule still ignores globs, so `rm src/lock*` stays allowed.

**Result.** The first state mention in command order, else the first locked mention. Its `path` is:

- the file relative to the root for a home project (the glob as written, for example `.ari/tasks/*.json`);
- `join(root, file)` for any other project.

`task` is the locking task's id for a locked mention.

**Limits.** No cap is needed. Distinct paths go through the finder's cache, and a hook that runs out of time already asks (`policy.ts`, `tests/hooks/projects.test.ts`).

### 5. Policy (`shell-policy.ts`, `write-policy.ts`)

- `write-policy.ts` exports `isProtectedState(file: string): boolean`, which is `isAriPath(file) && !matchesAny(file, AGENT_WRITABLE_ARI)`, and `ANY_FILE`. `protectedProblem` calls `isProtectedState`, so its messages do not change.
- `shell-policy.ts`:
  - removes `STATE_MENTION` and `mentioned()`, and imports `SHELL` and `INTERPRETER` from `shell-words.ts`;
  - computes the writer as today and, only when there is one, calls `mentionOf(projects, shellCommands(command), { cwd, directory, guarded })`;
  - keeps rule 1, `forbiddenReason`, `legacyReason` and `namesProject` in this file.
- The two reasons, with no people-only command words, are:
  - state: `the command names ${path}, which only ari writes, and ari does not resolve what its '${writer}' writes; read ari's state with 'ari task <id> --json', 'ari next --json', 'ari context', cat or jq, change a design or a contract with your editor tool, or ask a person to run the command`;
  - locked: `the command names ${path}, which task "${task}" locks, and ari does not resolve what its '${writer}' writes; run it with literal paths so that ari can check it, or ask a person to run it`.
- The decision is `ask`, or `deny` with the same reason when `insideRun()` holds. Inside an unattended `ari run` nobody answers, a headless agent's ask is refused without its reason, and a deny's reason reaches the model, so the agent learns the alternative. Codex and the other agents without an ask decision still turn the ask into a deny with the same reason.
- `ADVICE` goes.

### 6. Session start (`session-start.ts`)

A constant `STATE_RULE` holds the new line:

"- Read ari's state with 'ari task <id> --json', 'ari next --json', 'ari context', cat or jq, and change files with your editor tool: the shell hook stops a command that can write and names ari's own files under .ari/."

It goes after `- Change only files inside the active task's scope.` in `SESSION_RULES`, and after `- Work only on the active task, inside its scope. …` in `UNATTENDED_SESSION_RULES`. The managed AGENTS.md block (`agents-md.ts`) is unchanged: an agent without hooks never meets the prompt, and a block change rewrites AGENTS.md in every installed repository.

### 7. Test preload (`test-setup.ts`)

The root preload deletes `ARI_RUN`, as it already deletes the CI identity variables. Without it, a check that an agent runs inside an `ari run` turn would start `bun test` with `ARI_RUN` set, and the in-process hook suites would get a deny where they pin an ask. A test that needs a run sets the variable itself, and `tests/helpers/cli.ts` keeps dropping it for spawned commands.

### 8. Docs

- `docs/design.md`, "What the shell hook is for":
  - rule 3 describes resolution, the data rules, places and names, unsettled moves, code read against the project roots, the conservative reading, and the deny inside a run;
  - the "does not analyse" list says that rule 3 follows literal `cd`/`pushd`/`popd`, subshells, `$PWD` and names assigned a literal or `mktemp` path, and reads every other variable, glob, brace, `~` and substitution prefix conservatively;
  - the session-start paragraph and the hook table say "five fixed rules" and name the new one.
- `docs/reference.md`: the `before-shell` row says "ask when an unresolved write meets a name that resolves to ari's state or a locked file; deny instead inside an unattended run", and the session-start block gains the line. The unattended paragraph mentions both.
- `README.md`: "five fixed rules".
- `packages/ariadne/AGENTS.md`: "… judges only literal commands and must not grow into a shell interpreter; rule 3 follows only literal `cd`, `pushd` and `popd`, subshells, and names assigned a literal or `mktemp` path, and reads everything else conservatively …".

### 9. Tests

`tests/hooks/shell-mentions.test.ts` follows the layout of `shell.test.ts`: `evaluateHook` with the Claude adapter, decision and reason. Its fixtures:

- `repo`: a seeded repository with `src/app.ts` and `src/locked.ts`, after `ari install` and `startedTask` with `lock: ["src/locked.ts"]` and `scope: ["src/**"]`, task `add-the-feature`;
- `other`: a second repository with an active task;
- `idle`: an installed repository without a task;
- `scratch`: from `mkdtempSync(join(tmpdir(), "ari-mentions-"))`, removed in `afterAll`, with an existing directory `$SCRATCH/fx`.

Test repositories run with `ARI_TRUST_CONFIG=1`, as the helpers set. The cases run from `repo.root` unless stated; `$TASK`, `$SCRATCH`, `$OTHER` and `$IDLE` are replaced.

- Allow:
  - `S=$SCRATCH && cat > $S/agents.test.ts <<'EOF'` with a body that holds ``repo.write(`.ari/tasks/${id}.md`, x)``, ``read(`${repo.root}/.ari/tasks/${id}.json`)``, `.ari/knowledge/x.md` and `.ari/tasks/$TASK.json`;
  - the same with `$OUT` (unknown);
  - the same followed on the first line by `&& bun test $S/agents.test.ts`;
  - `cat <<'EOF' | tee $OUT/x.test.ts` with a body naming `.ari/tasks/$TASK.json`;
  - `S=$(mktemp -d $SCRATCH/gitexp-XXXX) && cd $S && git init -q r && cd r && mkdir -p .ari/tasks && echo '{"a":1}' > .ari/tasks/x.json`;
  - `S="$(mktemp -d)" && cd "$S" && mkdir -p .ari/tasks && echo '{}' > .ari/tasks/x.json`;
  - `cd "$(mktemp -d)" && git init -q && mkdir -p .ari/tasks && echo '{}' > .ari/tasks/x.json`;
  - `S=$SCRATCH && mkdir -p $S/r/.ari && cp .ari/config.json $S/r/.ari/`;
  - `R=$SCRATCH/fixture && mkdir -p $R/.ari/tasks && cd $R && python3 -c "open('.ari/tasks/x.json','w').write('{}')"`;
  - `python3 - <<'EOF'` with `p='.ari/designs/$TASK.md'` and a read and write of `p`;
  - `python3 - <<'EOF'` with `os.path.join('.ari/designs', name)`;
  - `node -e "const fs=require('fs');const p='.ari/tasks/$TASK.md';fs.writeFileSync(p,fs.readFileSync(p,'utf8'))"`;
  - `S=$SCRATCH && sed -i '' -e 's#.ari/knowledge/#fixtures/#' $S/probe.test.ts`;
  - `sed -i 's/\.ari\/knowledge/x/g' $F`;
  - each of `grep -rn decay .ari/knowledge`, `sed -n '1,40p' .ari/tasks/$TASK.json`, `find .ari/tasks -name '*.json'`, `git commit -m "$(cat <<'EOF'\nfix: .ari/tasks/x.json\nEOF\n)"` and ``git commit -m 'keep `.ari/config.json` readable'``, followed by `&& cat > $OUT/x <<'EOF'` with the body `x`;
  - `cd $SCRATCH/fx; python3 -c "open('.ari/tasks/x.json','w')"` (an unconditional `cd` to an existing directory);
  - `python3 -c "open('.ari/tasks/x.json','w')"` from `scratch` and from `idle.root`;
  - `python3 -c "open('$IDLE/.ari/tasks/x.json','w')"` from `repo.root`.
- Ask (state), each with its reason checked for the named path:
  - `python3 - <<'EOF'` with `json.dump({}, open('.ari/tasks/$TASK.json', 'w'))` (names `.ari/tasks/$TASK.json` and `'ari task <id> --json'`);
  - `python3 -c "import json; print(json.load(open('.ari/config.json'))['pack'])"` (names `.ari/config.json`);
  - `python3 - <<'EOF'` with `glob.glob('.ari/tasks/*.json')` (names `.ari/tasks/*.json`);
  - `cat .ari/tasks/$TASK.json | python3 -c "import json,sys; print(json.load(sys.stdin)['status'])"`;
  - `cat <<'EOF' | python3` with an `open('.ari/tasks/$TASK.json','w')` body;
  - `cat > $OUT/x <<EOF` (unquoted) with the body `$(python3 -c "open('.ari/tasks/x.json','w')")`;
  - `bash <<< 'rm -rf .ari'` (names `.ari`);
  - `rm -rf "$(git rev-parse --show-toplevel)/.ari"`, `cp x "$(git rev-parse --show-toplevel)/.ari/tasks/x.json"`, `echo '{}' > "$(pwd)/.ari/config.json"`, `dd of="$(pwd)/.ari/tasks/x.json"`, ``jq . .ari/config.json > "`git rev-parse --show-toplevel`/.ari/config.json"`` and ``node -e 'fs.writeFileSync(`${process.cwd()}/.ari/tasks/x.json`,"{}")'``;
  - `python3 -c "open(r+'/.ari/tasks/x.json','w')"` and `python3 -c "open(f'{root}/.ari/tasks/x.json','w')"`;
  - `cat > $OUT/.ari/tasks/x.json <<'EOF'` with the body `{}`;
  - `cd "$(git rev-parse --show-toplevel)" && python3 -c "open('.ari/tasks/x.json','w')"`;
  - `cd "$(git rev-parse --show-toplevel)/.ari/tasks" && python3 -c "open('x.json','w')"`;
  - from `join(repo.root, "src")`: `python3 -c "import os; open(os.path.join(root, '.ari', 'tasks', 'x.json'), 'w')"` and `bash -c 'cd "$(git rev-parse --show-toplevel)" && rm -f .ari/tasks/x.json'`;
  - `test -d $SCRATCH/missing && cd $SCRATCH/missing; python3 -c "open('.ari/tasks/x.json','w')"`, `if true; then cd $SCRATCH/fx; fi; python3 -c "open('.ari/tasks/x.json','w')"` and `cd $SCRATCH/missing || true; python3 -c "open('.ari/tasks/x.json','w')"`;
  - `cat > $S/fix.py <<'EOF' && python3 $S/fix.py` and `cat > $S/fix.sh <<'EOF' && bash $S/fix.sh`, each with a body that writes `.ari/tasks/x.json`;
  - `git ls-files .ari > $L && xargs rm < $L`, `git ls-files .ari > $L; while read f; do rm "$f"; done < $L` and `git ls-files .ari | tee >(xargs rm)`;
  - `p=$(echo .ari/tasks/x.json); python3 -c "open('$p','w')"`;
  - `echo "$(python3 -c 'open(".ari/tasks/x.json","w")')"`;
  - `sed -i 's/.*/rm -rf .ari/e' $F` and `sed -i 's/a/b/w .ari/tasks/x.json' $F`;
  - `cd .ari/tasks && python3 -c "open('x.json','w')"` and `cd .ari/designs && python3 -c "open('../tasks/x.json','w')"`;
  - `S=$SCRATCH; cd $S; cd -; python3 -c "open('.ari/tasks/x.json','w')"`;
  - `(cd $SCRATCH && mkdir -p .ari/tasks) && python3 -c "open('.ari/tasks/x.json','w')"`;
  - `python3 -c "open('$OTHER/.ari/tasks/x.json','w')"` from `repo.root` and from `scratch` (names the absolute path).
- Ask (locked):
  - `bash -c 'rm src/locked.ts'` (names `src/locked.ts` and task `add-the-feature`);
  - `D=src; python3 -c "open('$D/locked.ts','w')"`;
  - `pushd src && python3 -c "open('locked.ts','w')"`.
- Deny inside a run: with `process.env.ARI_RUN` set for the call and restored in `finally`, the first state ask case and `bash -c 'rm src/locked.ts'` are denied with the same reasons.
- Deny:
  - `cp x .ari/tasks/$TASK.json` with the reason containing `.ari/tasks/$TASK.json is written only by ari`;
  - `cat <<'EOF' | bash` with a body that runs the approve command (rule 1 sees the body on `cat`);
  - `bash <<'EOF'` with the same body.

`tests/hooks/shell-mentions-text.test.ts` checks:

- the exact state reason for the first ask case;
- the exact locked reason;
- that `SESSION_RULES` from `tests/helpers/session-text.ts` holds `STATE_RULE` at index 2;
- that `docs/reference.md` holds the new line and `docs/design.md` and `README.md` say "five fixed rules";
- that `docs/design.md` and `docs/reference.md` say that rule 3 denies inside an unattended run;
- that `packages/ariadne/AGENTS.md` names the bounded tracking of rule 3.

`tests/helpers/session-text.ts` and the `UNATTENDED_RULES` list in `tests/cli/run-unattended.test.ts` gain the line. The check `shell-in-run` runs the in-process hook suites with `ARI_RUN=check` in the environment, which pins the preload.

## Acceptance criteria

- AC-1: Kinds 2 to 5 are allowed in a repository with an active task: a probe test written through `cat` with a heredoc naming `.ari/...` in plain paths and template literals (known and unknown target variable, also run by `bun test` on the same line), scratch fixture repositories built after `mktemp -d`, after `cd "$(mktemp -d)"` and by copying `.ari/config.json` into them, a python heredoc on `.ari/designs/<id>.md` or `os.path.join('.ari/designs', …)` and `node -e` on `.ari/tasks/<id>.md`, `sed -i` with an `s` script naming `.ari/knowledge/`, and `grep`, `sed -n`, `find` and fixed commit messages that name `.ari` beside an unrelated unresolved write.
- AC-2: The hook still asks when an unresolved write meets a name that resolves to protected state or a locked file of a project with an active task or a fault. This covers kind 1 and piped reads into an interpreter, heredocs, unquoted heredoc substitutions and here-strings for interpreters and shells, paths whose prefix is a substitution, a variable or a placeholder, unknown directories, a dynamic `cd` into `.ari`, code run from a subdirectory, moves that may not have happened, scripts and lists that the same line writes and then runs or reads, substitution output, `echo "$(…)"`, sed `e` and `w`, places inside `.ari`, and absolute paths into another active repository from anywhere. The reasons name the path, the writer and the alternatives, or the locked file and its task, and inside an unattended run the same commands are denied with the same reasons.
- AC-3: `cp x .ari/tasks/<id>.json` is still denied with the `before-edit` reason. Every plain write and people-only refusal keeps its decision, here-documents and here-strings included, every locked ask case keeps asking (`<` inputs and the operands of `cp -t` count), and the locked hook suites pass unchanged, also with `ARI_RUN` set in the environment that runs them.
- AC-4: The session start's rules carry the new line after the scope line (interactive) and after the "Work only on the active task" line (unattended). The test helpers pin it, and the AGENTS.md block is unchanged.
- AC-5: `docs/design.md`, `docs/reference.md`, `README.md` and `packages/ariadne/AGENTS.md` describe the new rule 3, its bounded tracking, the deny inside a run and the five fixed rules. A test reads them back, and the command drift test passes.

## Scope

Changes:

- `packages/ariadne/src/services/hooks/shell-words.ts` (documents, separators, expanded, heredoc owner and quoting, shared `SHELL` and `INTERPRETER`);
- `shell-writes.ts` (`isReader`, `sedScripts`, `copySources`);
- new `shell-places.ts` and `shell-mentions.ts`;
- `shell-policy.ts` (rule 3 wiring, reasons and the deny inside a run);
- `write-policy.ts` (`isProtectedState`, `ANY_FILE` exports);
- `session-start.ts` (the new line);
- `policy.ts` and `projects.ts` only if wiring needs it;
- the root `test-setup.ts` (delete `ARI_RUN`);
- tests: `tests/hooks/shell-mentions.test.ts`, `tests/hooks/shell-mentions-text.test.ts`, `tests/helpers/session-text.ts`, `tests/cli/run-unattended.test.ts`;
- docs: `docs/design.md`, `docs/reference.md`, `README.md`, `packages/ariadne/AGENTS.md`.

Left alone:

- rules 1, 2 and 4, and `shellSteps`;
- `before-edit`, the managed AGENTS.md block (`agents-md.ts`) and every other hook event;
- the locked suites `tests/hooks/shell.test.ts`, `projects.test.ts`, `people-only.test.ts`, `session-start.test.ts` and `waiting.test.ts`;
- the locked suites `tests/cli/hooks.test.ts`, `hook-expiry.test.ts`, `agents-block.test.ts`, `import-surface.test.ts` and `command-drift.test.ts`.

## Risks and open questions

- **Missed writes (accepted).** The hook stays early feedback, and `ari verify` decides.
  - A script written in one shell command and run in a later one is not caught: the body is data, and a script path is not a writer. The same line is caught (feeds a script).
  - A probe test written and run by `bun test` on the same line is allowed on purpose (kind 2).
  - A substitution inside a heredoc whose target rule 2 resolves leaves no unresolved writer, so rule 3 never runs. That gap predates this task.
- **More readings, not fewer, in code.** Code run from a subdirectory of a governed project now reads `.ari/...` against the project root as well as the place. That asks where 0.10 asked too; the cost is that `python3 -c "open('.ari/tasks/x.json','w')"` from `src`, which would write `src/.ari/...`, still asks.
- **Unsettled moves are conservative.** `test -d $S && cd $S; …` reads later names against both places even when the `cd` ran. Joining with `&&`, which agents do by habit, avoids that.
- **Pipelines in zsh.** zsh runs the last command of a pipeline in the current shell, so a `cd` there could move the place. A `cd` in a pipeline is never certain and gives the union, so this is covered.
- **mktemp template paths.** These are `X` placeholders, not real directories. Resolution relies only on ancestors, which match the real directory, and `governing()` accepts missing paths. A template inside the repository resolves into the repository, so a fixture there is a nested path and not the project's `.ari`.
- **Readers piped into interpreters.** `cat .ari/tasks/<id>.json | python3 -c …` asks, because a reader's arguments count once its output feeds a non-reader. `jq` alone or `ari task <id> --json` read the same data without a prompt, and the reason says so. A narrower rule (count only when stdin is code or argv) would allow `echo .ari/tasks/x.json | python3 -c "open(sys.stdin.read().strip(),'w')"`, so it is rejected.
- **The heredoc owner fix.** This changes which command holds a body. Rule 2 never reads `inputs` or `documents`, and `everyCommand` recurses into documents, so rules 1 and 2 keep their decisions. The locked suites pin that.
- **Deny inside a run.** It is stricter than an ask, but nobody can answer an ask there, and the deny lets the agent read the alternative. The two other asks of the hook (the decision limit in `policy.ts` and a payload without a command or path) stay asks; they are outside this task.
- **The preload.** Deleting `ARI_RUN` in `test-setup.ts` affects every package's tests. No other package reads it, and the CLI helper already drops it for spawned commands.
- **Open question: none blocking.** Should locked-file globs (`rm src/lock*`) ask? This design keeps the 0.10 behaviour (allow), because `tests/hooks/shell.test.ts` pins it.
