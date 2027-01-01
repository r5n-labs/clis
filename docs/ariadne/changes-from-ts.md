# Changes from the TypeScript Ariadne

Every deliberate difference between Ariadne and its last version in TypeScript, 0.18, with its reason. A difference that is not listed here is a bug.

## Command line

| TypeScript | Blood | Reason |
|------------|-------|--------|
| A failure is drawn with a frame and colours | `error:`, `hint:` and `caused by:` lines on stderr, without a frame; at a terminal `error:` is red and the hint dimmed, and `--json`, `NO_COLOR` and `TERM=dumb` leave the colours out | the house style of the CLIs written in Blood; the JSON document is the same but for the next row |
| A page of the help is the same everywhere, so a terminal breaks its long lines inside words | at a terminal a description goes on below its own column, and one behind a very long command starts below that command; every other reader gets the page of TypeScript byte for byte | a person can read the help in 80 columns |
| `ari task`, `ari check`, `ari done` and `ari verify` have no colours | at a terminal `pass`, `ok` and `done` are green, `FAIL`, `FAILED`, `REGRESSED` and `unreadable` red, and `blocked` yellow | a person sees at once what needs them |
| The JSON document of a failure without a hint has no `hint` | `"hint": null` | `clikit` writes the same members for every CLI written in Blood; a reader that asks for the hint finds none in both |
| With `--json` the text of a failure is written before its JSON document | after it | `clikit` does so for every CLI written in Blood; only a terminal shows the order, because the text goes to stderr and the document to stdout |
| Below `caused by:` stands the hint of that cause | it is left out | a failure of `clikit` keeps the messages of its causes, as the JSON document of both versions does; the hint of the failure itself is shown |
| A warning of `ari update` stands in a frame on stdout, and with `--json` on stderr | on a plain line on stderr in both cases, as the other warnings of ari | stdout holds the answer alone |
| Questions, menus and the memory browser need a terminal on stdin and stdout | on stderr as well. Without one there, `ari --interactive` and `ari memory --browse` refuse with exit 2, and a command that would ask on its way does what it does without a terminal | the questions are drawn on stderr, and nobody can answer what they do not see |
| `ari review` says in a frame on stdout, and with `--json` on stderr, that argus may send the source of the changed files to its model | on a plain line on stderr in both cases | stdout holds the answer alone |
| `--help` or `--json` twice behind a command that stands behind `--`, as in `ari -- agents --help --no-json --json` | the help, or the refusal of an unknown command, comes first, where TypeScript says that the option can only be provided once; a command that would run is refused by both | cli-core only meets it while it reads the words a second time, and nothing runs in either case |
| A word that is no option, such as `---x`, given twice: `-----x can only be provided once` | `Unknown option: ---x`, as when it is given once | the message of TypeScript shows a word that nobody typed; both exit with 2 |
| No completion command | `ari completions <bash, zsh or fish>` prints a static completion script for both `ari` and `ariadne` | completion does not start ari on every Tab, and the scripts need no bash-completion package |

## Signals and programs

| TypeScript | Blood | Reason |
|------------|-------|--------|
| SIGHUP, SIGINT or SIGTERM ends ari by the signal itself when no clean-up is registered, and in the middle of anything | ari notices the signal at its next wait, cleans up and always exits with 129, 130 or 143 | one way out for every command; a shell shows the same code for both |
| A git command that runs when the signal arrives goes on | it gets SIGTERM, two seconds, then SIGKILL, before ari cleans up | git removes its lock files on SIGTERM, and nothing runs on behind the back of the clean-up |
| A wait for a lock hears no signal until it is over, up to ten seconds | it ends at once | the wait is the same as any other |
| `ps`, which tells the start of a process, is looked up in every entry of `PATH` | in the absolute entries only, like git | an entry such as `.` lets a project put a program of its own in the way |
| An agent or a command given as a relative path is started as it is written; whether the system looks it up from the directory of the program or from that of ari depends on the version of macOS | from the directory of the program everywhere | the wrong directory finds no program, or another one with the same name |
| On macOS a program given as a relative path keeps the `DYLD_*` variables of its environment | it loses them; by its whole path it keeps them | ari starts a relative program through `/usr/bin/env`, and macOS takes these variables away from every program of its own. A script that `/bin/sh` or another program of macOS reads never had them |
| The start of ari's own process is asked for once | once for each lock | a call takes about 3 ms on macOS and none on Linux |
| A process group with the number 0 or 1 in a run file would get the signals | nothing is sent | 0 is ari's own group and 1 every process of the user; no group that ari starts has them |

## Gates

| TypeScript | Blood | Reason |
|------------|-------|--------|
| A pack may ask for a section named `constructor` or another property that every JavaScript object has; writing the template of a design then fails with a `TypeError` | the template says `Fill this section.` there, as for every other section without words of its own | TypeScript finds the property of the object instead of an instruction |
| A directory without the right to write, which a check left in the worktree of the base commit, makes its removal fail: the gate ends with `ENOTEMPTY`, and the directory stays | ari gives itself the right and removes it | the worktree has to go on every path, and the directory is ari's own |
| When git is stopped while it makes that worktree, `.git/worktrees` keeps an entry for it | ari looks for the entry that names its directory and removes it | nothing of a gate should stay after a signal |
| `ari next` fails with `EACCES` when the `lock` of a ready task matches a file that ari may not read | it names the next action; `ari task <id> --start` still fails for that task | `ari next` needs only the names of the locked files, so it reads none of them |
| | `ari check --mutants <n>` alters changed lines in a copy and names those that no check notices | a check that passes whatever the code says proves nothing |

## Reviews

| TypeScript | Blood | Reason |
|------------|-------|--------|
| A file of the change whose name is not UTF-8 stays in the review copy, or the review fails in the middle with `ENOENT` | the review is refused before it starts, with the tag `ReviewCopyUnreadableName`: `the name of <path> is not UTF-8, so ari cannot tell whether it configures the reviewer` | the name could be one of an environment or a settings file, and ari can neither judge nor rename it |
| A `package.json` with half a surrogate pair or more than 128 levels is compared like any other | it counts as changed, so the reviewer gets the version of the base | the limits of Blood's reader, see [Values](#values); the stricter answer |
| What argus or a reviewer prints may hold half a surrogate pair or more than 128 levels | it is read as no JSON: argus gives no evidence, and the review has no verdict | the same limits; neither is ever a pass |
| A text of a candidate of argus that is too long can be cut inside a character above U+FFFF, and half of it stays | the character is left out | texts are UTF-8 in Blood and cannot be cut there |
| A finding of a reviewer may name a line from 2^64 on | the answer is refused | see [Values](#values) |
| `.agents` is the only folder of its kind that the copy for a reviewer withholds | `.agent`, `_agents` and `_agent` are withheld as well | Antigravity CLI reads each of them like `.agents`, so a change could give its own reviewer hooks and rules |

## Files

| TypeScript | Blood | Reason |
|------------|-------|--------|
| `<file> is not valid JSON (JSON Parse error: Expected '}')` | `<file> is not valid JSON (expected str, found Token.End at 1:2 (byte 1))` | the words of the parser differ, and Blood's name the place |
| `EPERM: operation not permitted`, and the names of rare errors of the system | `EACCES: permission denied`, and the words of the system for a rare error | Blood gives both refusals as one kind |
| Without `HOME`, the home comes from the account by a call of the system | from the program that knows the accounts (`id -P` or `getent`), and a failure `Ari cannot tell the home directory of this user` when it is missing | Blood has no such call; the directory is the same |
| `Cannot edit JSON`: a text that is not JSON gives the words of the parser alone, and one with something behind its value is changed | `Cannot edit JSON: <words of the parser>` for both | ari reads the text before it changes it, so neither happens in a command; a file that is no JSON must not be written |
| A line of the journal, a record in an earlier commit or a state file such as the receipts of an installation may hold half a surrogate pair | it is read with U+FFFD in its place | such a file is no JSON for a strict reader, and ari would count or undo less without a word |
| On macOS, a path in another case or another normal form gets the stored spelling from the system, also below a directory that may be entered but not listed | ari looks the name up in the listing of its directory, so below such a directory it keeps the spelling that was given, and also for a file with two names in one directory that differ only in letters such as `I` and `ı` | Blood has no call that names an open file |
| On macOS, `/.vol/<device>/<inode>` becomes the path of the file | it stays as it is | no call tells ari the path of an inode |
| A settings file, `AGENTS.md` or the configuration may hold bytes that are not UTF-8; an installation or a removal writes U+FFFD over them, and a removal of named hooks that finds nothing of ari there answers `unchanged` | the file is refused and stays as it is: `<file> is not UTF-8 text`. A removal of everything passes over such a file when it holds nothing of ari | the file belongs to the user, and what stood there would be lost |

## Agents and runs

| TypeScript | Blood | Reason |
|------------|-------|--------|
| A signal while ari writes down the group of an agent that is held back is heard afterwards, and the agent starts | the agent never starts, and the run ends | the write is a wait like any other |
| A file that is neither a program nor a text (it holds a NUL byte) fails as `AgentStartFailed` when it is started directly, and ends with 126 behind the gate | it ends with 126 in both ways | Blood hands such a file to a shell when the system refuses it, as the gate does |
| An agent named like a property of every JavaScript object (`--agent constructor`) is found, and fails with a `TypeError`, or as a review agent with `is not configured as a review agent` | `No agent "constructor" is configured` | there is no such agent |
| `ari agents add <preset> --name constructor` fails with `AgentExists`, `ari agents remove constructor` answers `removed` and writes the configuration, and the choice of the routing takes such a name for a configured agent | there is no such agent: adding one is refused as an invalid configuration, removing one changes nothing, and the choice fails with `No agent named "constructor" is configured, and ari has no preset of that name` | TypeScript finds the property of the object instead of an agent |
| The version that a program of an agent tells is cut after 200 UTF-16 units, even inside a character beyond U+FFFF | the cut leaves out the whole character | half a character is no text in Blood |
| The result of Claude with a `subtype` named like such a property gives a line without `status`, which no later ari can read | the status is `error`, as for every other unknown `subtype` | the turn would be missing from the totals |
| A number from 2^64 on, or an exit code beyond 2^53 - 1, may stand in a line of a turns file | the line is passed over, like every line that ari does not know | counts are 64-bit integers; ari writes no such number |
| A ledger entry with a number from 2^53 - 1 on makes ari count for ever when it names the next one | refused: `The ledger entry <name> has a number that nothing can follow` | a double cannot count any further there, so no name is ever free |
| A file that a commit of the branch lists and whose content is missing in the repository is read as an empty one | refused: `git cat-file --batch could not read <object> in <directory>` | an empty configuration or an empty record is another answer than the real one |
| `.ari/config.json is not valid JSON (JSON Parse error: ..)` for a file on the branch | the words of Blood's parser, as in "Files" | see there |
| A worker starts with the options of Bun that ari itself was started with | it starts with the words of ari alone | the program is ari itself, there is no Bun |
| When the start time of a new worker cannot be read, ari says that the worker could not start, and the worker goes on | ari stops that worker and says what it could not read | nobody would know of a worker that goes on |
| A signal while a command of the configuration runs kills it at once | it is told to end and has two seconds before it is killed | the same as for every other command that ari starts |
| The time of the last attempt in `.git/ari/run/notify.json` may have any form that `Date.parse` takes, some of them in the zone of the machine | the form that ari writes, `2026-01-05T10:00:00.000Z`; with another one the file is read as a damaged one | the others depend on the time zone of the machine, and only ari writes this file |
| `.git/ari/run/notify.json cannot be read (JSON Parse error: <words>)` | the words after `JSON Parse error:` are those of Blood's parser, as in [Files](#files) | see there |
| A run names the directories that it leaves alone in the order of the file system | in the order of their names | the report is the same on every system |
| A record or a contract that this version cannot read for certain (see "Values", "Patterns" and "Verify") is read | the task is skipped, or fails its integration with `verify cannot judge the combined tree of <branch>: ..`, and the run goes on with the others | what ari cannot judge is no pass, and it concerns only that task |
| `ari agents add` and the routing flags of `ari install` offer the presets `claude`, `codex`, `gemini` and `opencode`, and `run.usage` takes five parsers | `antigravity` is a preset as well, and `antigravity-json` and `antigravity-stream-json` are parsers. An ari that does not know these two refuses a configuration that names one | see [Hooks](#hooks) |
| `ari agents add` takes `--model`, `--name` and `--role` | `--service`, `--auto` and `--archived` change how the preset `opencode` works on tasks. With `--auto` the trust of a person is not carried over | OpenCode starts many workers faster through its background service, and an agent that approves its own actions is for a person to allow |
| The preset `opencode` offers the task role only, and `--review-agent opencode` is refused | It reviews with rules that let it only read, which the review command passes to it. `ari doctor` looks for the program behind `env` | the rules hold whatever the user configured, and the check for changed files stays behind them |

## Updates

| TypeScript | Blood | Reason |
|------------|-------|--------|
| The registry is asked with `fetch` | with the `curl` that an absolute entry of `PATH` holds; without one the newest release is unknown: `There is no curl on PATH.` | the TLS of Blood itself has not been audited |
| A request that fails gives the words of Bun: `the registry could not be reached (Unable to connect. Is the computer able to access the url?)` | the same sentence with words of ari in the brackets | the words belong to the engine |
| `NODE_EXTRA_CA_CERTS` adds certificates to those of the system | a request that fails for its certificate is made once more with that file in their place | curl knows only one file at a time |
| A SOCKS proxy in `ALL_PROXY` is passed over, and the request goes out directly | it is used | a person who sets a proxy does not want a request beside it |
| The request offers compressed answers | it offers none | the answer has a few hundred bytes |
| A time in `update.json` may have any form that `Date.parse` takes | the form of RFC 3339, which ari writes; with another one the cache is old | the others depend on the time zone of the machine |
| Bytes in `cli-state.json` that are not UTF-8 become U+FFFD and are written back | refused, and the file stays as it is | a file of the user must not change behind their back |
| The package runs wherever Bun runs | on macOS on arm64 and on Linux on x64 and arm64 with glibc or musl; elsewhere, and where the package of the platform is missing, every command and hook ends with exit code 1 and one line that says so | the program is native, and these are the platforms that it is built for |
| `dist/cli.js` is ari | `dist/cli.js` is left for an `ari run` that started before the update, and turns into the native ari | such a run starts its workers with Bun and this path, and a worker must be its child |
| An ari below `node_modules/@r5n/ariadne` counts as installed by a package manager | one below `node_modules/@r5n/ariadne-<machine>` as well, for bun and npm | the program lies in the package of its platform |

## Setup

| TypeScript | Blood | Reason |
|------------|-------|--------|
| A manifest of the user install that cannot be understood is told with the words of Bun or of its schema: `cannot be read: JSON Parse error: Expected '}'` | with words of ari: `cannot be read: The file is not valid JSON`, `cannot be read: schema must be a number` | the words belong to the engine and to a library |
| `ari doctor` names worktrees without a lease in the order in which the system lists the directory | in the order of their names | the first one stands in the command of the hint, so the same state gives the same hint |
| Colours have as many shades as the variables of the terminal promise | they are those of its own palette, with the codes that TypeScript uses when it cannot tell | a person has set that palette, and it is there in every terminal |
| A name with a lone flag letter, a soft hyphen, half of a Korean syllable or a selector that has nothing to select takes the cells that Bun counts | it takes those that Blood counts, so its column may be moved by one or two cells | both follow the tables of Unicode, which leave these cases open |

## The questions of an installation

| TypeScript | Blood | Reason |
|------------|-------|--------|
| `ari install` in a terminal draws a line in front of everything, frames around the state, the plan and the result, and coloured signs in front of messages, all on stdout | each part stands below its title on plain lines, and messages are plain lines, with `warning:` or `error:` in front of those about a problem and their other lines beside that word; all of it is on stderr, where the questions are | the house style of the CLIs written in Blood; stdout stays free for what a command answers |
| A moving sign says `Looking at this repository`, `Writing <file>` and `Checking the installation` | only what was done is said, a line for each target after it was written | each of these takes less than a second, and lines that stay are what a person needs when a run stops |
| The question for the name of a model does not take a name that starts with `-`, and says so below the field | it says so and asks again | `clikit` checks an answer after it was given |

## Patterns

| TypeScript | Blood | Reason |
|------------|-------|--------|
| A search takes as long as it needs | A search that takes more than 10 million steps from one place, or too many in a text of more than 65,536 bytes, is a failure | Blood's engine has a budget; an answer of "nothing found" would hide a secret or let a command pass |
| Without the flag `u`, a match can end inside a character above U+FFFF | That search is a failure | texts are UTF-8 in Blood and cannot be cut there; it can happen with a backslash before such a character in a shell command, and the port of that code reads whole characters instead |

## Values

| TypeScript | Blood | Reason |
|------------|-------|--------|
| JSON may hold half a surrogate pair (`"\ud800"`) | Such a document is refused like one that is not JSON | texts are UTF-8 in Blood and cannot hold it |
| JSON may be nested as deep as memory allows | A document with more than 128 levels is refused, and a line of the journal like that counts as no event | the limit of Blood's reader; the files of ari have fewer than ten |
| An integer may be as large as a double | An integer from 2^64 on is refused: `<path> is too large: ari counts up to 18446744073709551615` | counts are 64-bit integers; the refusal names the reason instead of rounding |
| A glob may repeat a `!(..)` that has an empty alternative, such as `*(a\|!())` | Such a glob is refused: `repeats a !(..) that has an empty alternative, which ari cannot match` | what it matches depends in `Bun.Glob` on the order in which it tries things, and a scope must not be decided differently without a word |

## Secrets, private data and local notes

| TypeScript | Blood | Reason |
|------------|-------|--------|
| The scan and the redaction answer for a line of any length | A line of more than 65,536 bytes whose search takes too many steps is refused: `The search for secrets and private data gave up on line 2, which has 65538 characters` | the budget of Blood's engine, see above; "nothing found" would be a guess. Prose, minified code, source maps and base64 of several times that length are searched to the end. Refused are a line that repeats the first letters of a token, and more than about 400,000 letters and digits without another sign between them |
| A local entry of any shape is compared with a text | An entry with such a line is refused: `The search for hosts, addresses and keys gave up on the local entry <id>` | a copy of it could not be found, and the text would look clean. More than 65,536 letters and digits in front of `://` are enough; an entry has at most 1,200 bytes unless the configuration allows more |
| The place of an id can end inside a character above U+FFFF, and half of it stays | The whole character is hidden | texts are UTF-8 in Blood and cannot be cut there; it happens only behind an id with less than twelve digits |
| When ari may not look into the directory of the local entries, or into that of the active task and its record, there are none | a failure: `EACCES: permission denied, stat '<path>'` | the guard would take every text for clean, or excuse a copy that was committed during the task |
| A changed design, contract or knowledge entry whose name is not UTF-8 is not searched | refused: `<path> cannot be searched for private data, because its name is not UTF-8` | ari cannot open it by the name that git gives, and would commit it unread |
| A symbolic link whose target is not UTF-8 is searched with U+FFFD in its place | a failure that names the link | what is committed is not what was searched |
| A search never gives up, so there is no such refusal | the refusal starts with the place of the text: `The note: The search for secrets and private data gave up on line 2, ..` | the author has to find it |
| Before it searches the files of ari that changed, git is asked for every changed path | git is asked only about `AGENTS.md`, `CLAUDE.md`, `.ari/tasks`, `.ari/designs` and `.ari/knowledge` | the same files are searched, and git no longer compares every file of the repository a second time |

## Hooks

| TypeScript | Blood | Reason |
|------------|-------|--------|
| `ari hook constructor <event>` answers `function Object() { [native code] } hooks run only as in-process plugins` with exit 1, and so does every property that a JavaScript object has | `Unknown agent "constructor"` with exit 2 | TypeScript finds the property of the object instead of an agent |
| `toolArgs`, the JSON text in a payload of Copilot, may be nested as deep as memory allows | more than 128 levels are refused, so the hook denies the command | the limit of Blood's reader; an answer of "no command" would let the command pass unseen |
| An edit of `/.vol/<device>/<inode>` is judged by the path of the file | it is refused: `ari cannot tell which file <path> is` | no call tells ari the path of an inode, and the file may be one that the project guards |
| `ari scope --staged` judges a commit that finishes a task by the contract that is staged with it, whatever the record froze | it refuses the commit when the two are not the same, unless only files of ari itself are staged | a scope that was widened after `ari done` let the commit through, and only `ari verify` refused it |
| The payload of an event may be in UTF-16 behind its byte order mark | it is no JSON, so an edit and a command are denied and any other event goes on with a warning | ari reads UTF-8; no agent writes anything else |
| At a stop, a new or changed file below `.ari/knowledge/` counts as a change that no gate has passed, so the agent is sent back to `ari done` once for each one | it does not count, for a stage that passed and for one that waits for a person; it still does when the contract locks the file, and where git does not have the tree that the record names | ari itself writes there, `ari done` accepts such a change while its gates run, the next `ari done` still checks it, and agents are told to record there what they learn |
| The journal keeps the first 500 UTF-16 units of a command, and the brief of a session the first 59 of the reason for a snapshot, also when the last one is half a character | such a character is left out as a whole | texts are UTF-8 in Blood |
| Lists and tables in the `config.toml` of Codex may lie in each other as deep as memory allows | with more than 64 levels ari says that it cannot tell whether Codex trusts the project | the limit of Blood's reader; ari never takes a project as trusted in settings that it cannot read |
| A time in `~/.ari/seen.json` or `~/.ari/notices.json` may have any form that `Date.parse` takes, and a list counts as an object | only a time as ari writes it counts, and only an object, so ari shows the notice again and writes the file anew, and `ari doctor` says until then that this agent never ran its hook | only a file that somebody edited is concerned |
| A setting `-0` is not the `0` that a receipt records, so it stays when ari takes its settings out | they are the same number, so it goes | JSON that ari writes has no `-0`; ari records only `false` today, so no file of it is concerned |
| ari sets up five agents: `claude`, `codex`, `gemini`, `cursor` and `copilot` | `antigravity`, the Antigravity CLI, is the sixth and stands last in every list, and the skill in `~/.agents/skills/` is `for Codex, Gemini CLI, Copilot CLI and Antigravity CLI`. The TypeScript ari, and one in Blood before this agent, take a `~/.ari/user-install.json` that names it for one that they cannot understand | Gemini CLI serves no personal account since 18 June 2026, and Google moves its users to Antigravity CLI |
| A `hooks.json` holds events, and each event groups or handlers | the one of Antigravity CLI holds named hooks: `ari` in a project, `ari-user` in the home. What stands under other names stays, and a file that this agent could not read is refused, also one with comments | it is the format of that agent, which runs no hook at all of a file with a mistake |

## Knowledge and context

| TypeScript | Blood | Reason |
|------------|-------|--------|
| A score adds up logarithms of the C library, which are wrong in the last bit for about one number in two thousand, and not for the same ones on macOS and Linux | each logarithm is rounded correctly | the same search gives the same order on every system; no difference in order or score showed in 230,000 generated steps |
| `ari context --budget` takes any whole number, `1e21` too | at most 9,007,199,254,740,991 tokens; more is refused with exit code 2 | the number is printed in the answer and in the text, and above this limit it could not be kept exactly |
| `ari approve <id> --answer <text>` records the answer alone as a decision, which `knowledge.maxEntryBytes` limits | the decision is the question, an empty line and `Answer: <text>`, and its id comes from the words of the question; the limit still counts the answer only, so an entry can be longer than `knowledge.maxEntryBytes` | a decision such as "yup" tells nobody what was decided, and a person cannot shorten what an agent asked |
| | the characters of the question that nobody sees are written out, such as `\u001b`, and private data and local knowledge that got into the record by hand or became local after the block are taken out | the question is data of an agent, and the entry is committed |
| The same answer to the same question of a task becomes a second entry | the active decision that holds both stays the only one; one that holds only the answer, as earlier versions wrote it, gets the question and keeps its id, scope and date. Another answer to the same question becomes an entry of its own, as before | one decision stands once in the knowledge |
| `ari note --global` writes every text, one that an entry already says as `<id>-2` | refused with `KnowledgeRepeated` when an active entry says the same or nearly the same; `--supersedes` corrects that entry and `--keep-both` keeps both | a reworded note made a second and a third version of one fact |
| `ari memory <id> --archive` sets `supersededBy` only with `--superseded-by` | also when an active fact, pattern or gotcha begins with the same six words | whoever reads the old entry finds the one that holds now |
| | `--evidence` names the code that shows an entry, and the context, `ari memory`, the sleep pass and `ari doctor` say when it changed | knowledge about changed code can be wrong, and nobody noticed |
| | `ari memory <id> --helped` and `--misled` record what an entry did for a task; one that misled more tasks than it helped comes last | how often an entry was read says nothing about whether it was right |

## Sleep

| TypeScript | Blood | Reason |
|------------|-------|--------|
| Two entries are merge candidates from `mergeSimilarity` on | also below it when two facts, patterns or gotchas have the same first six words; the cluster then has `sameOpening` | versions of one fact in other words share little more than their start |
| | the candidates have `gone`: entries that name files which a commit deleted | knowledge about removed code is wrong knowledge |
| | the candidates have `changed` and `misled`, and the budget archives entries that misled tasks first | what is probably wrong should be looked at, and go, before the rest |
| An entry of the sleep ledger may keep a file in base64 that is none, or has no padding or the letters of an address; what can be read of it is used | refused: `Invalid sleep ledger entry <file>: archived[0].original.content must be base64` | an undo would write other bytes than the ones that were kept; ari itself writes the common form |
| When ari may not look into `.ari/knowledge`, an undo says that every file `is missing` | a failure: `EACCES: permission denied, stat '<path>'` | the files are there, and the hint to restore them from git would be wrong |

## Snapshots

| TypeScript | Blood | Reason |
|------------|-------|--------|
| An entry of the snapshot history may keep a file in base64 that is none, or has no padding or the letters of an address; what can be read of it is used | the entry cannot be read: `written[0].before.content must be base64` | a restore would write other bytes than the ones that were kept; ari itself writes the common form |
| A kept file whose bytes are UTF-8 but that stands in base64 is shown in base64 | shown as text, with `"encoding": "utf8"` | the same bytes; ari itself writes such a file as text, so only an entry that somebody edited is concerned |

## Importing the memory of Claude Code

| TypeScript | Blood | Reason |
|------------|-------|--------|
| When ari may list the memory directory but not look at its files, it finds no files and says that there is nothing to import | refused: `ari cannot read Claude Code's memory directory <path> (EACCES: permission denied, lstat '<file>')` | the files are there, and nobody would hear of them |

## The menu

| TypeScript | Blood | Reason |
|------------|-------|--------|
| `ari --interactive` puts its name into a coloured box, the suggestions into a frame, and draws a line in front of everything, all on stdout | the name, the suggestions as the help shows them but broken between words where the terminal is too narrow, and the good-bye are plain lines on stderr, where the questions are | the house style of the CLIs written in Blood; stdout stays free for what the commands answer |

Its lists look like those of the browser below.

## Browsing the memory

| TypeScript | Blood | Reason |
|------------|-------|--------|
| The browser draws a line in front of everything, a frame around the text of an entry or a snapshot, and coloured signs in front of messages, all on stdout | the text stands below its title on plain lines, whose long ones break between words, and messages are plain lines, with `warning:` and `hint:` in front of those about a failure; all of it is on stderr, where the questions are | the house style of the CLIs written in Blood; stdout stays free for what a command answers |
| The hint of the choice under the pointer stands in brackets beside its label, and the terminal breaks it | it stands beside the label without brackets, or in a row below it when it has no room there | `clikit` draws every list like this |
| A choice that cannot be picked is dimmed, and says why only where ari has a hint for it | without a hint it says `not available` | `clikit` tells it in words, because not every terminal dims |

## Compacting

| TypeScript | Blood | Reason |
|------------|-------|--------|
| There is no way to remove a done task; `ari verify` reports its record as deleted | `ari compact` removes the files of done tasks that are merged and names them in `.ari/pruned.json`, which `ari verify` reads | after some dozen tasks `.ari/tasks` holds megabytes that nothing reads |
| | 0.18 does not know `.ari/pruned.json`: its `ari verify` reports the removed tasks, and it can give their ids to new tasks | everybody who works on the repository needs this version before the first run |

## Configuration

| TypeScript | Blood | Reason |
|------------|-------|--------|
| `knowledge.compactOnStop` is an unknown key, so the configuration is refused | with it, the `stop` hook compacts between two tasks; it is off by default and stands in no configuration that ari writes | see [Compacting](#compacting) |
| `routing` and `review.agent` may name an agent `constructor` or another property that every JavaScript object has, although `agents` does not define it | refused: `<path> names agent "constructor", which agents does not define` | TypeScript finds the property of the object instead of an agent; the task would only fail when the agent starts |
| An unknown key in a file below `.ari/` gives the hint to fix or restore the file | the hint also says to update this ari, with its version, when a newer one wrote the key | in a team with different versions the key can be right and the ari too old |
| `ari install` writes a new `.ari/config.json` without `$schema` | a new configuration names the schema for editors; an existing one stays as it is | editors check and complete new configurations, and committed files stay as they are |

## Trust

| TypeScript | Blood | Reason |
|------------|-------|--------|
| The commands that a person is asked about stand in a frame | on plain lines on stdout, below `Commands that ari would run for this repository` | the house style of the CLIs written in Blood; the lines are the same |
| A trust record may hold half a surrogate pair in its texts | such a record counts as none, so ari asks again | texts are UTF-8 in Blood; a digest or a path that only resembles another one must not count as trust |

## Signatures

| TypeScript | Blood | Reason |
|------------|-------|--------|
| A signature whose key has the type `constructor`, or the name of another property that every JavaScript object has, ends in an internal error (`TypeError`) | refused: `a constructor key cannot make a ssh-ed25519 signature` | TypeScript finds the property of the object instead of the kinds of signatures; no such key exists, and ari refuses in both versions |

## Shell commands

| TypeScript | Blood | Reason |
|------------|-------|--------|
| About ten thousand commands inside each other, each one in a here-document of the one before, end in an internal error (`RangeError`), which the hook answers with `ari could not check this before-shell event: Maximum call stack size exceeded.` | above 1,000 commands inside each other the same answer names the reason: `More than 1,000 commands stand inside each other` | the hook must answer, and each level is read again for the one above it, so many levels take long |
| A string of about 20 MB between double quotes that holds more than a million here-documents is split at its first quote | read to its closing quote | the pattern of TypeScript gives up at a limit of its engine |
| A line that changes to about 25 directories which do not exist (`cd a; cd b; ..`), or that puts a variable twice into itself as often (`A=$A$A`), keeps the hook busy for minutes | refused: `The command changes directories and variables too often for ari to follow it` | each step doubles the places where the next command may run, or the text; ari stops at 16 MiB of them, and the hook then denies the command |
| A quoted word may hold substitutions inside each other as deep as memory allows; a thousand levels take four seconds, and twice as many several times that | refused above 64 MiB of code, which is about four thousand levels: `The command holds too much code inside other code for ari to read it` | the code of each level holds all of the deeper ones, and the hook must answer before the agent gives up on it |
| A name with `*`, `?` or `[..]` in a command is compared with ari's names for as long as it takes | a comparison that takes too many steps, or a pattern that ari cannot translate, counts as a match | the budget of Blood's engine, see [Patterns](#patterns); the answer decides whether the command is stopped |

## Front matter

Contracts, knowledge entries and packs are read with the YAML package of Blood instead of `Bun.YAML`. No text gives another value than with TypeScript; these are refused although TypeScript reads them, or refused in other words:

| TypeScript | Blood | Reason |
|------------|-------|--------|
| `<label> is not valid YAML (YAML Parse error: Unexpected token)` | `<label> is not valid YAML (unexpected indentation at line 3, column 1)` | the words of the parser differ, and Blood's name the place |
| A text may both be broken and repeat a key: Bun reports one of the two | Blood may report the other | the parsers give up at different places |
| A plain text may start with a comma in block style (`title: , x`), and a comma in the first column may follow a bracket, a key without a value or a comment | refused | not YAML; quote the text or indent the comma |
| Control characters, U+FFFE and U+FFFF may stand outside quotes, and control characters below U+0020 also between quotes | refused, except for tabs | not YAML; ari itself writes every text in quotes, and such a character there as `\u001b` |
| A tag or an anchor may stand before `?`, a tag before a mapping whose first key is a number, true, null or tagged, a lone `!` before nothing | refused | Bun gives the tag to the key as well, or reads it in brackets and in lines in two ways |
| A text may start with a `...` line, or hold a byte order mark outside quotes or in front of a later line | refused, except for a mark at the very start | Bun counts one more document, or reads the mark as a letter |
| Tabs may stand among the blanks of a block scalar; an empty one that names its indentation and keeps its line breaks (`a: \|2+`) may be followed by a last line of blanks | refused in some places where Bun reads them | the two parsers draw the line elsewhere, and Bun counts one more line break for the second |
| A value may be nested as deep as memory allows, and aliases may repeat each other without end | more than 128 levels, more than 100,000 values with every alias counted as what it stands for, and more than 1,000 brackets left of their mapping are refused | limits against files made to exhaust ari |

## Decisions

| TypeScript | Blood | Reason |
|------------|-------|--------|
| A base commit whose configuration requires signatures and holds a value that only Blood refuses (see [Values](#values) and [Configuration](#configuration)) requires them | every command that asks for the rule fails with the refusal | the answer "nothing has to be signed" would let the working tree turn the rule off |
| The time of a decision may have any form that `Date.parse` takes, some of them in the zone of the machine | the form that ari writes, `2026-01-05T10:00:00.000Z`; another one gives `the decision's time <time> cannot be read`, as a time that is none does in TypeScript | a person signs only times that ari wrote, and the same record must not be good on one machine and bad on another |
| The payload of a signature may hold half a surrogate pair | it does not match: `payload` | texts are UTF-8 in Blood; ari never signs such a text |

## Approvals

| TypeScript | Blood | Reason |
|------------|-------|--------|
| `Skipped the proposal file <name>: JSON Parse error: <words>` | the words after `JSON Parse error:` are those of Blood's parser, as in [Files](#files) | see there |
| A signal while the proposal of a recorded decision is put away ends ari at once | ari says that it was interrupted and ends with the code of the signal; the decision stands, and its proposal shows as stale | a failed clean-up is only a warning, but an interruption must not be taken for one |
| The list of what waits for a person holds every blocked task | a question of a task that is done on the default branch (`refs/remotes/origin/HEAD`) is left out; `ari approve <id> --answer` still answers it, and when ari cannot tell, the question is shown | the branch of a merged task keeps its last state, so a clone with several working trees went on asking what nobody has to answer |
| Enter with nothing ticked in the form of `ari approve` says "Please select at least one option." and explains Space and Enter in place of the line with the keys | it says "Pick at least one decision, or press Esc to record nothing", and the keys stay below it | who wants to record nothing looks for the way out |
| A tab in a question of the form stands as a tab | it stands as two spaces | the width of a tab depends on the place where it starts, so a line with one could leave the frame |
| The description of a decision in the form is cut after 99 UTF-16 units, also inside a character | it is cut in front of that character | half a character is not text |

## Presence

| TypeScript | Blood | Reason |
|------------|-------|--------|
| `~/.ari/agent-approvals.json is not a valid permission for agents: JSON Parse error: <words>`, and the same for `confirm.json` | the words after `JSON Parse error:` are those of Blood's parser, as in [Files](#files) | see there |
| A key or a time in `agent-approvals.json` or `confirm.json` may hold half a surrogate pair | the file is not valid, so nothing confirms until a person repairs it | texts are UTF-8 in Blood, and a damaged file must not permit anything |
| The dialog could answer with a number in quotes, which counts as that number | it counts as no known answer: `LocalAuthentication failed with code NaN` | the script prints numbers only, and neither answer confirms |
| A terminal that cannot be read ends with the error of the runtime | `Cannot ask at the terminal: <reason>` | the runtime is another one, and the message says what ari was doing |
| An agent has started ari when one of nine variables is set | `ANTIGRAVITY_AGENT` is the tenth | Antigravity CLI sets it for the commands that it runs |

## Verify

| TypeScript | Blood | Reason |
|------------|-------|--------|
| A record or a configuration that holds an integer from 2^64 on, or nests deeper than 128 levels, is read, from the working tree or from a commit | the run fails and names the file, with its commit if it has one | TypeScript leaves out such a file only when it is not valid. This version cannot read it, and leaving it out would judge the task by other files |
| The contract of a task, in the working tree or as it was when a stage passed, may repeat a `!(..)` that has an empty alternative in a glob of its scope or lock (see [Values](#values)) | the run fails and names the glob | the scope of a finished task must not be decided differently without a word |
| The time of an event may have any form that `Date.parse` takes, some of them in the zone of the machine | the form that ari writes, `2026-01-05T10:00:00.000Z`; another text with a digit in it is refused with `VerifyTimeUnreadable` | the contract of a stage is chosen by these times, and the same history must not be judged differently on two machines |
| `the configuration at <ref> cannot be read: JSON Parse error: <words>` | the words after `JSON Parse error:` are those of Blood's parser, as in [Files](#files) | see there |
| A record that changed only from one half of a surrogate pair to another one has changed | both are read as U+FFFD, so it counts as the same | texts are UTF-8 in Blood; such a half stands in a record only where ari cut an output within a character |
