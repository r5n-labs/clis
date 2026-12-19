# Report and set up decision signing in doctor and install

## Problem
<!--
What is wrong or missing, for whom, and what happens today.
-->
The signing task lets a repository require signed decisions. A repository that never turns signing on, though, keeps forgeable approvals, answers and accepted contracts, and nothing tells its owner. Turning it on also takes three manual steps:

- edit `.ari/config.json`;
- write a correctly formatted line in `.ari/allowed_signers`;
- configure git to sign with SSH.

A person who uses a key without presence, such as an ed25519 file or an ssh-agent key that never asks for confirmation, gets signatures that an agent running as that person can produce too. Nothing warns them. And the file that roots this trust, `.ari/allowed_signers`, must not become something an agent can set up for itself with one ari command.

## Context
<!--
What already exists that this design has to respect.
List the committed knowledge entries you consulted by id, one per line: - <id>: why it matters (find them with ari memory --search <words>). Never cite a local: entry or copy its text; designs are committed.
-->
**Doctor.**
- `services/doctor/run.ts` `runDoctor` builds the checks. `configured()` runs the ones that need a configuration; its `first` list holds `trust` and goes right after `configuration`.
- `REPOSITORY_ONLY` lists the checks that are skipped outside a repository, and `NEEDS_CONFIGURATION` the ones skipped when the configuration is missing or invalid. `tests/cli/doctor.test.ts` pins both lists, and `tests/cli/local-knowledge.test.ts` pins the second one for an unreadable configuration.
- `services/doctor/result.ts` has `pass`, `warn` and `fail`; `commands/doctor-render.ts` prints each check's detail and hint as they are.
- Doctor never writes (`tests/cli/doctor.test.ts`: "reads without writing").
- The healthy-repository test pins the full list of check names, `warn: 0` and every check `ok`.

**Install.**
- `commands/install.ts` runs install with the flags `agent`, `check`, `dryRun`, `gitHooks`, `hooks`, `pack`, `reviewAgent`, `reviewModel`, `taskAgent`, `taskModel` and `yes`. `visual` is `ctx.interactive`, which core sets only when stdin and stdout are terminals and `--json` is off; `asking` is `visual && !yes`, and only then does install show the plan and ask `Write these changes?` before it applies.
- `services/install/answers.ts` turns flags into `FlagAnswers` and, without prompts, into `InstallAnswers` (`unattendedAnswers`). A layer flag such as `--git-hooks` plans only its own target in a repository that is set up. `commands/install-prompts.ts` asks the questions: pack, agents, targets, routing.
- `services/install/planner.ts` `planInstall` turns answers into ordered `PlannedTarget`s (configuration, `AGENTS.md`, hooks, git hooks, routing) with `TargetKind = AgentKind | "config" | "git" | "routing" | "memory"`. `services/install/apply.ts` `executePlan` runs them, first as a preview through an overlay file view, then for real; a target that throws becomes a `failed` row with the error's reason and hint, the rest `pending`, and nothing is written when the preview fails. Routing is the model for a target that edits `.ari/config.json`: `routingEdit` parses with `parseJsonObject`, checks the result with `configProblem` and writes `jsonObjectText`, which goes through the comment-keeping `editJson` of `services/hooks/json-edit.ts`.
- `services/install/self-check.ts`, `services/install/commands.ts` (install and undo commands per kind), `commands/install-render.ts` (status, plan, result lines, the text report) and `commands/install-check.ts` (`--check`'s `install plan` drift line, whose hint rebuilds the command with `--yes`) switch over every target kind.
- `tests/services/install-planner.test.ts` and `install-apply.test.ts` (locked) build `InstallState`, `InstallAnswers` and `InstallPlan` literals, and `bun check` is an invariant, so every new field must be optional. `tests/cli/install-paths.test.ts` pins the top-level keys of the install report, so the report gains no key.

**The shell hook.** `services/hooks/shell-policy.ts` `forbiddenReason` denies the people-only actions (`ari approve` in every mode, `ari memory --restore`, `ari uninstall`, the people-only words of older versions) with a reason that asks a person to run them; `restoresSnapshot` shows how a flag of one subcommand is matched wherever it stands. `tests/hooks/people-only.test.ts` pins the denied and allowed forms.

**What the signing task provides** (`services/decisions/`):
- `git-signing.ts` `signingSetup(root)`: `{ setup: { program, principal, keyFile, literal, publicKey, keyType, fingerprint }, reason: null }` or `{ setup: null, reason }`. It reads `gpg.format`, `user.signingkey`, `user.email` and `gpg.ssh.program` through `gitConfigEntry`, which also returns each value's scope, refuses a `gpg.ssh.program` outside the global or system scope, and finds the program only through absolute `PATH` entries. `publicKey` is `<type> <base64>` without a comment.
- `allowed-signers.ts`: `workingSigners`, `parseSignerLine`, principal pattern matching (with `*`, `?` and `!`), `listsPrincipal`.
- `policy.ts` `requiresSigning(config)`, `sign.ts` `DECISION_NAMESPACE` (`ari-decision`), `ari-paths.ts` `ALLOWED_SIGNERS_PATH`, and the requirement of OpenSSH 8.8 or later.

**Test fixtures.** `createRepo` points `GIT_CONFIG_GLOBAL` at a fixture file and sets `GIT_CONFIG_NOSYSTEM=1`, so no test sees the developer's signing key unless the test configures one. `tests/helpers/signing.ts` makes ed25519 test keys (`makeKey`), configures git with them (`signingKey`) and writes signer lines. `tests/helpers/pty.ts` `inPty` drives the real CLI in a pseudo-terminal, `tests/helpers/terminal.ts` `inTerminalSteps` scripts the guided install's prompts and records them, and `ariWithoutTerminal` runs with piped streams.

**Knowledge entries consulted:**
- ariadne-s-editjson-and-cli-core: the config edit must go through ariadne's `editJson`, which keeps JSONC comments, not cli-core's `updateJson`.
- ari-covers-the-run-loop-task: setup stays a local, file-based step; ari does not generate or upload keys.
- no-source-or-test-file-may: the doctor check and the install target are new modules, not additions to `run.ts` or `planner.ts`.
- tests-reach-the-typed-confirmation-of: a real terminal in tests is `inPty`, piped refusals use `ariWithoutTerminal`.
- an-ari-note-or-commit-message: commit messages and notes with people-only words go through a file.

## Options
<!--
Two or more ways to solve the problem, each with what it costs.
-->
1. **A doctor check, plus an opt-in install target `--signing` that only a person at a terminal can apply, and that an interactive install offers only when git can already sign with SSH.**
   - **Cost:** the doctor's healthy repository gains one warning until signing is on, which is the owner's wish. The install surface also gains a flag and a target kind, and the shell hook one more people-only form.
2. **Generate a key in `ari install`.**
   - **Cost:** ari would hold private key material and choose key types for people. Hardware keys need their own tools anyway. Rejected.
3. **Turn signing on by default in new installs.**
   - **Cost:** every repository breaks for people without SSH signing, and every older ari breaks on its configuration. The owner chose off by default.

## Decision
<!--
The option you chose, and why it beats the others.
-->
Option 1.

### What the signing setup adds
`SigningSetup` gains `programScope` (the git config scope of `gpg.ssh.program`, `null` when ssh-keygen is the default) and `keyScope` (the scope of `user.signingkey`), both from the `gitConfigEntry` calls it already makes. `allowed-signers.ts` gains:
- `keyListing(text, principal, publicKey, now)`: whether a line lists the key for the principal in `ari-decision` now, read as `ssh-keygen -Y verify` reads it (OpenSSH's `sshsigopt_parse` and `check_allowed_keys_line`): its principals match, it holds the same key type and key, it is not a `cert-authority` line, its `namespaces` is absent or matches `ari-decision`, and its `valid-after` and `valid-before` (UTC, `YYYYMMDD[HHMM[SS]]` with an optional `Z` or `UTC`) cover now. When no line does, it names the first line that would, but for its dates (`{ listed: false, window: { line, from, until } }`), and `windowText` words those dates;
- `unreadableLine(text)`: the 1-based number of the first line that is neither empty, a comment nor a line that OpenSSH accepts: `parseSignerLine` reads it, and its options are only `cert-authority` and quoted `namespaces`, `valid-after` and `valid-before` values (names in any case, each once, dates that parse, `valid-before` after `valid-after`), and no date with a `Z` or `UTC` suffix, which OpenSSH 8.8 to 9.0 reject, or `null`. A line that OpenSSH rejects never verifies, so ari must not count it; `keyListing` still reads a suffixed date, so install refuses a key that such a line revoked instead of listing it again.

### The doctor check
A new module `services/doctor/signing.ts` holds `checkSigning(root, config)`, named `decision signing`. `configured()` runs it right after `trust` (in `first`), and `REPOSITORY_ONLY` and `NEEDS_CONFIGURATION` list it right after `trust`, so the skipped lists name it.

**When `decisions.signing` is absent or `"off"`,** it warns:
- detail: `decisions.signing is off: an agent that edits .ari/tasks can forge approvals, answers and accepted contracts`;
- hint: `ari install --signing`.

**When it is `"required"`,** it fails only on problems of the repository, which break signing and verification for everyone, in this order:
- `.ari/allowed_signers is missing, but decisions.signing is required` (hint `ari install --signing`);
- `line <n> of .ari/allowed_signers cannot be read` (hint `Fix the line in .ari/allowed_signers by hand, then run 'ari doctor' again`);
- `ssh-keygen is not on an absolute PATH entry, so ari cannot check signed decisions`, found with `absoluteProgram` (`Bun.which` over the absolute entries only); hint `Install OpenSSH 8.8 or later and put the directory of ssh-keygen on PATH as an absolute path`.

Problems of this person on this machine are warnings, so a teammate who never decides anything still gets a green doctor:
- `you cannot record decisions here: <reason>` with the reason that `signingSetup` gives, a `gpg.ssh.program` in the repository's own git config included; hint `git config --global gpg.format ssh && git config --global user.signingkey <key file>, with user.email set`;
- `you cannot record decisions here: .ari/allowed_signers does not list your key <type> <fingerprint> for <email> in the namespace ari-decision`, when `keyListing` finds no line; hint `ari install --signing`;
- `you cannot record decisions here: line <n> of .ari/allowed_signers lists your key <type> <fingerprint> for <email> only from <date> until <date>` (only the dates the line sets, as `YYYY-MM-DD HH:MM:SS UTC`), when the only lines that list it have dates that exclude now; hint `Set user.signingkey to a key that .ari/allowed_signers lists for now, or have a person change the line by hand`.

**When it passes those,** it looks at the key type:
- a type that does not start with `sk-` warns with `your signing key (<type>) needs no touch, so any process running as you, an agent included, can sign with it`, hint `Use an sk- key, or add the key to ssh-agent with 'ssh-add -c' so each use is confirmed`;
- an `sk-` key passes with `signs as <email> with <type> <fingerprint> through <program> (<scope> git config); the key asks for a touch unless it was made with no-touch-required`, or `(the default)` when `gpg.ssh.program` is not set. Neither the public key nor `ssh-keygen -Y verify` shows whether an `sk-` key was made with `ssh-keygen -O no-touch-required`, so the pass says so rather than implying presence.

The check reads files and git config; it never writes and never starts `ssh-keygen` or the signing program. Because the email, the program and the reasons come from git config that a process in the repository can set, `renderChecks` in `commands/doctor-render.ts` passes every detail and hint through `visibleLine` (`services/doctor/result.ts`): `escapeHidden`, plus tabs and line breaks as `\u0009` and `\u000a`, so each check stays on one line and a planted `user.email` cannot print a forged check; the JSON keeps the raw text. The install target's messages use the same escape for git config values.

`tests/cli/doctor.test.ts` gains `decision signing` in its pinned lists, and `tests/cli/local-knowledge.test.ts` in its skipped list. The healthy repository now reports that one warning (`summary.warn: 1`, and only that check not ok). This is the intended change: a healthy repository without signing is one whose decisions can be forged.

### The install target
A new module `services/install/signing.ts` holds the target's logic; the existing modules only wire it in.

**Types.** `TargetKind` gains `"signing"`. `InstallFlags` gains `signing?: boolean` and `FlagAnswers` `signing: boolean | undefined`, so `--no-signing` (which the boolean flag accepts) is kept as `false` and answers the guided question with no; `hasChoices` counts only `true`, so `--no-signing` alone still takes the up-to-date shortcut. `InstallState` gains `signingRequired?: boolean` (set from the configuration that `detectInstallState` already reads), `InstallAnswers` and `InstallPlan` gain `signing?: SetupResult`. Every new field is optional and absent means no signing, so the locked literals still type-check and every existing answer, plan and report is unchanged.

**Answers.** The flag `--signing` (`Require signed decisions: set decisions.signing to required and list your SSH signing key in .ari/allowed_signers`) is a layer. Given without `--agent`, a kind flag or the routing flags, both `unattendedAnswers` and `promptAnswers` return answers that plan no agent, target or routing and set up the configuration and the `AGENTS.md` block only when `needsSetup` says so, as `--git-hooks` does; the guided install then asks no question before the plan. In a repository that is set up, the plan therefore holds only the signing target; in one that is not, it also creates `.ari/config.json` and the block, because the signing edit needs the configuration. Together with other layers, the other layers are answered as today. `commands/install.ts` then resolves `signingSetup(root)` once and puts the result into `answers.signing`, so the plan shown and the plan applied hold the same key.

**Asking.** After the routing question, `commands/install-prompts.ts` offers signing only when the configuration will exist and is valid, `signingRequired` is not true, neither `--signing` nor `--no-signing` was given, `ARI_RUN` is not set, and `usableSigning` (the same check that the target makes before it edits: `signingSetup` succeeds, `user.email` can be a principal, and no line limits the key to dates that exclude now) returns the setup, so answering yes can never fail the preview and stop the rest of the guided install. It prints one dim line naming the key (`Signing lists <type> <fingerprint> of <email> in .ari/allowed_signers and sets decisions.signing to required`), then asks `Require a signature on people's decisions?` with default no; yes puts the setup into `answers.signing`. `--yes`, `unattendedAnswers` and the up-to-date shortcut never set it, so every existing plan, prompt sequence and summary stays as it is when git has no SSH signing key, which is the case in every existing test.

**Plan and apply.** `planInstall` appends a `signing` target after routing when `answers.signing` is set, and copies it into `plan.signing`. `executePlan` runs it through `signingEdit(signing, config, signers)` from `services/install/signing.ts`, a pure function over the two files' texts (read from the overlay in a preview, from disk when applying):
- when `signing.setup` is null it throws `Exit` with the tag `InstallSigningUnavailable`, the message `git cannot sign with SSH here: <reason>` and the hint `Set git up to sign with SSH as for signed commits (git config --global gpg.format ssh, git config --global user.signingkey <key file>, and user.email), then run 'ari install --signing' again`; the row fails and nothing is written;
- a `user.email` with whitespace, a comma, a quote or a pattern character (`*`, `?`, `!`), or that starts with `#`, cannot be a principal: the same tag, `user.email "<email>" cannot name you in .ari/allowed_signers`, so a planted email cannot widen the line to other principals;
- a key that `keyListing` finds only on lines whose dates exclude now: the same tag, `line <n> of .ari/allowed_signers lists your key <type> <fingerprint> only ... , so ari will not list it again`, because a `valid-before` is how a key is revoked and a fresh line would undo the revocation;
- `.ari/allowed_signers`: unless `keyListing` already finds the key for the principal now, it appends `<email> namespaces="ari-decision" <type> <base64>` and a line break (adding one first when the file does not end in one), creating the file when it is missing; a line that OpenSSH rejects or a `cert-authority` line does not count, so a working line is added;
- `.ari/config.json`: it parses the text, sets `decisions.signing` to `"required"` (keeping any other key of `decisions`), checks the result with `configProblem` (an `InvalidConfig` exit otherwise) and writes it through `jsonObjectText`, the comment-keeping `editJson`, so the rest of the file keeps its bytes; a missing file fails with `.ari/config.json does not exist, so ari cannot require signed decisions` and `Run 'ari install' first`.

It writes `.ari/allowed_signers` first, so a failure between the two writes never leaves signing required without the signer. It returns two rows of kind `signing`: `.ari/allowed_signers` with the principal in `key` and `<type> <fingerprint> (user.signingkey from the <scope> git config)` in `detail`, then `.ari/config.json` with `key` `decisions.signing` and `detail` `required`. Each is `created`, `updated` or `unchanged`, so a second run reports the target unchanged and writes no byte. `undo` is `null` (turning signing off is a hand edit); `installCommand` is `ari install --signing`.

**Showing it.** `planText` shows the signing rows in their own section, like routing: `Decision signing`, the principal, the key type and fingerprint with the key's git config scope (escaped and wrapped to the plan's width), each file's action, and the line `ari 0.10 rejects decisions in .ari/config.json: upgrade every copy of ari first`; a failed row shows its reason. `resultLine`, `targetName` (`decision signing`), the text report (which adds a signing row's detail) and the self-check (`decision signing`: the configuration requires signing, and `.ari/allowed_signers` can be read and lists the principal) handle the kind. `--check` reads the same rows; its drift hint keeps `--signing` and leaves out `--yes`.

The tags of these refusals stay in the code, but `executePlan` turns a target's error into a `failed` row with only its reason and hint, so the reference describes them by their reason, not by a tag.

**Only a person applies it.** `.ari/allowed_signers` is the root of trust for decisions, so `commands/install.ts` checks, right after the flags and before it reads the repository's state:
- `requireOutsideRun("ari install --signing")`: while `ARI_RUN` is set it refuses with `InsideRun`, `--dry-run` and `--check` included, as `ari approve`, `ari memory --restore` and `ari uninstall` do;
- `--signing` with `--yes` is a usage error (exit 2): `--signing needs your confirmation; drop --yes`;
- `--signing` without `--dry-run` or `--check` fails with `Exit` tag `InstallSigningNeedsTerminal` unless the install is the guided one (`ctx.interactive`: stdin and stdout terminals, `--json` off): `'ari install --signing' lists a signing key that CI trusts, so it writes only after a person confirms the plan in a terminal: stdin and stdout must both be terminals, without --json`, hint `A person runs 'ari install --signing' in a terminal; add --dry-run to see the plan without writing`;
- on a terminal it applies only after the guided install's own `Write these changes?`; a run with nothing to change asks nothing and reports `unchanged`;
- `services/hooks/shell-policy.ts` denies `ari install` (and `ariadne install`, under any path or package runner) whenever `--signing` or `--signing=<value>` stands among the words after the binary, before or after `install`, with the reason `'ari install --signing' chooses whose signatures CI trusts; ask a person to run it, and pass text that contains these words in a file, as in 'git commit -F <file>'`, because the hook also reads a commit message or a search pattern that names the command. Every other `ari install` form stays allowed.

### Documentation and tests
**Documentation:**
- `docs/reference.md`: the doctor table gains the `decision signing` row; `ari install` gains `--signing` in its heading, options table and examples, with the target's rows, its terminal rule, its refusals and the plan section; the `kind` list gains `signing`; Signed decisions says how to turn it on with `ari install --signing`; the `before-shell` row names `ari install --signing`.
- `docs/design.md`: Security names `ari install --signing` among the people-only actions and why only a person sets up the allowed signers; the shell hook's rule 1 names it; the doctor and presence warning are described with signing.
- `README.md`: the setup paragraphs and Signed decisions name `ari install --signing`, its terminal rule and the doctor check; the hooks paragraph names it among what the hooks refuse.
- `packages/ariadne/AGENTS.md`: `ari install --signing` among the people-only actions that the shell hook denies.
- `SECURITY.md`: the people-only list and rolling signing out name `ari install --signing` and the doctor check.

**Tests (written first):**
- `tests/cli/doctor-signing.test.ts`: signing absent and off (warn with the fix); required with a missing file, an unreadable line and no `ssh-keygen` on an absolute `PATH` entry (fail); no git signing setup and a repository-local `gpg.ssh.program` (warn naming the reason); an unlisted key and a key listed only for another namespace (warn); an ed25519 key (warn about touch); a fake `sk-` key as a `key::` literal listed in the file with `gpg.ssh.program` in the global config (pass, naming the principal, type, fingerprint, program and `global git config`), without starting `ssh-keygen`; the check's place in the order and doctor writing nothing.
- `tests/cli/install-signing.test.ts`: `--signing` in a pseudo-terminal with an ed25519 test key writes the configuration and the line after `Write these changes?`, and doctor then warns only about touch; piped stdio and `--json` refused with `InstallSigningNeedsTerminal` and nothing written; `--yes` exit 2; refusal without `gpg.format ssh` and of a pattern email; `--dry-run` and `--check` with piped stdio; a second run unchanged; the rest of `.ari/config.json` kept byte for byte (its key order and indentation; ari's configuration is plain JSON, so `editJson` keeps the layout rather than comments here); a listed key unchanged; `--signing` alone planning only its target in a set-up repository, and also the configuration and the block in one that is not; the guided question offered only with a signing key and not when signing is required, and `--yes` never turning it on.
- `tests/hooks/people-only.test.ts`: the denied `install --signing` forms with their reason, a commit message naming it included, and `install`, `install --yes`, `install --agent claude --hooks`, `install --git-hooks`, `install --dry-run --json` and `install --check` still allowed.
- Agreement with OpenSSH, checked against `ssh-keygen -Y verify` in the same tests: doctor fails on lines with an unquoted `namespaces` value, an unknown option, a repeated option, a date that does not parse or a `valid-before` before its `valid-after`, warns that a `cert-authority` line lists no key, and names the line and its dates for an expired or not yet valid key; install appends for the first kind and refuses the last; a line break in `user.email` prints as `\u000a`; `ARI_RUN` refuses `--signing` and hides the guided question; `--no-signing` answers no; a pattern email or a revoked key is never offered; `--signing` with other layers plans them first and `--check` keeps every flag but `--yes`.

## Acceptance criteria
<!--
One line per criterion of the contract, written as - AC-1: what must be true.
The ids must be exactly the ids of the contract's criteria.
-->
- AC-1: ari doctor has a check named 'decision signing' right after 'trust', and lists it after 'trust' among the skipped checks outside a repository and when the configuration is missing or cannot be read; with decisions.signing off or absent it warns 'decisions.signing is off: an agent that edits .ari/tasks can forge approvals, answers and accepted contracts' with the fix 'ari install --signing'; with signing required it fails only on problems of the repository (.ari/allowed_signers missing or holding a line it cannot read, or ssh-keygen not on an absolute PATH entry) and warns 'you cannot record decisions here: <reason>' when git cannot sign (the reason of the signing setup, a gpg.ssh.program in the repository's own git config included) or when the file lists no key for user.email in the namespace ari-decision; it warns when the signing key is not an sk- key ('your signing key (<type>) needs no touch, so any process running as you, an agent included, can sign with it') and otherwise passes, naming the principal, the key type, its SHA256 fingerprint and the signing program with the git config scope it comes from; it writes nothing
- AC-2: ari install --signing plans and applies a signing target: it sets decisions.signing to required in .ari/config.json through the comment-keeping JSON edit and appends '<user.email> namespaces="ari-decision" <key type> <key>' to .ari/allowed_signers when no line holds that principal and key; given alone it plans only that target; it needs stdin and stdout to be terminals (Exit tag InstallSigningNeedsTerminal otherwise, before anything is written) except with --dry-run or --check, together with --yes it is a usage error (exit 2), and on a terminal it applies only after the install's own confirmation; it refuses with a hint naming the git settings when git cannot sign with SSH, --dry-run and --check show the plan without writing, and a second run reports the target unchanged; any field it adds to InstallState or InstallAnswers is optional, and absent means no signing
- AC-3: Interactive ari install asks 'Require a signature on people's decisions?' (default no) only when git can sign with SSH and signing is not yet required, --yes never turns signing on, and every existing install plan, prompt sequence and summary is unchanged when git has no SSH signing key
- AC-4: The shell hook refuses 'ari install --signing' (and 'ariadne install --signing', with or without other flags) from an agent as a people-only action whose reason asks a person to run it, while it still allows every other ari install form
- AC-5: docs/reference.md (doctor, install, the people-only commands), docs/design.md and the README describe the doctor check, ari install --signing and its terminal rule; packages/ariadne/AGENTS.md lists ari install --signing among the people-only actions that the shell hook denies; the command drift test passes

## Scope
<!--
The files and areas the change touches and what it leaves alone; keep it inside the contract's scope.
-->
**Touches:**
- a new `services/doctor/signing.ts`, the wiring in `services/doctor/run.ts`, and `commands/doctor-render.ts` for the escaped text;
- a new `services/install/signing.ts`, and `types.ts`, `answers.ts`, `planner.ts`, `apply.ts`, `self-check.ts`, `commands.ts` and `state.ts` under `services/install/`;
- `commands/install.ts`, `install-prompts.ts`, `install-render.ts` and `install-check.ts`;
- `services/decisions/git-signing.ts` (the two scopes), `services/decisions/allowed-signers.ts` (`keyListing`, `windowText`, `unreadableLine`, and fields split only at spaces and tabs, as OpenSSH splits them) and `services/decisions/public-key.ts` (the same field split);
- `services/hooks/shell-policy.ts`, for the people-only form; `services/hooks/json-edit.ts` is reused unchanged;
- the two new test files, the pinned lists in `tests/cli/doctor.test.ts` and `tests/cli/local-knowledge.test.ts`, `tests/hooks/people-only.test.ts` and shared helpers under `tests/helpers/` if a test needs one;
- the reference, the design document, the README, `packages/ariadne/AGENTS.md` and `SECURITY.md`.

**Leaves alone:**
- `ari uninstall`: turning signing off is a hand edit, documented as such;
- key generation;
- signing and verification themselves, and the texts that agents read (the session-start rules and the `AGENTS.md` block).

The existing install suites and the signing task's suites are locked.

## Risks and open questions
<!--
What could go wrong and what you could not settle; write None if nothing.
-->
- **A permanent warning:** the doctor warning shows in every repository that has not turned signing on. That is the owner's choice. If it proves noisy, a later change could let a repository say `"off"` explicitly to silence it, but this design warns for both absent and `"off"`, as the owner asked.
- **Agent confirmation is invisible:** doctor cannot see whether an ssh-agent key was added with `-c`, so a confirming agent with a non-`sk` key still warns. The hint names both remedies.
- **The terminal rule is a speed bump:** an agent that fakes a terminal and gets past the shell hook can still run `ari install --signing`, or answer the guided install's question. The change to `.ari/allowed_signers` then shows in the pull request, where `configChanges` names the added key and CODEOWNERS can require a person's review.
- **A planted key:** `user.signingkey` and `user.email` may come from the repository's own git config, which an agent can write, and an agent running as the person can also write the global config. Install does not refuse a local key, because people configure signing per repository; instead the plan shows the key's fingerprint and the git config scope it comes from before the person confirms, and the pull request shows the line.
- **Upgrading other copies:** writing `decisions` makes ari 0.10 reject the configuration. The plan says so before the person confirms, and the docs repeat it.
- **Readings of AC-2 for the person who approves the review:** AC-2 says install appends the line "when no line holds that principal and key". Install reads "holds" as OpenSSH's verifier does: a line that lists the key for the principal only in another namespace, only as a `cert-authority`, or with options that OpenSSH rejects does not count, so install appends a working line; and a line whose dates exclude now makes install refuse rather than append, so it never undoes a revocation. AC-2 also asks for terminals on stdin and stdout; install additionally refuses `--json` in a terminal with `InstallSigningNeedsTerminal`, because its confirmation exists only in the guided install. Both are stricter than the wording and pinned by tests.
- **Keys made with no-touch-required:** an `sk-` key made with `ssh-keygen -O no-touch-required` signs without a touch, and neither its public key nor `ssh-keygen -Y verify` shows it, so doctor cannot warn; its pass detail and the docs say so.
- **Reading the file as OpenSSH does:** `keyListing` and `unreadableLine` follow OpenSSH's option parser; a later OpenSSH option would make doctor fail on a line it cannot read until ari learns it, which errs on the side of the verifier.
