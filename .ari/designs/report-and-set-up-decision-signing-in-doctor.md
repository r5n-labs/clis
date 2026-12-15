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
- `services/doctor/run.ts` `runDoctor` builds the checks. `configured()` runs the ones that need a configuration (`trust`, `agent binaries`, `tasks` and so on).
- `REPOSITORY_ONLY` lists the checks that are skipped outside a repository, and `NEEDS_CONFIGURATION` the ones skipped when the configuration is missing or invalid. `tests/cli/doctor.test.ts` pins both lists, and `tests/cli/local-knowledge.test.ts` pins the second one for an unreadable configuration.
- `services/doctor/result.ts` has `pass`, `warn` and `fail`.
- Doctor never writes (`tests/cli/doctor.test.ts`: "reads without writing").
- The healthy-repository test pins the full list of check names and `warn: 0`.

**Install.**
- `commands/install.ts` and `services/install/` handle install:
  - flags (`agent`, `check`, `dryRun`, `gitHooks`, `hooks`, `pack`, `reviewAgent`, `reviewModel`, `taskAgent`, `taskModel`, `yes`);
  - a planner with `TargetKind = AgentKind | "config" | "git" | "routing" | "memory"`;
  - answers from flags or prompts (`commands/install-prompts.ts`); a flag such as `--git-hooks` or the routing flags is a layer that plans only its own targets;
  - on a terminal without `--yes`, the visual install shows the plan and asks for a confirmation before it applies;
  - `apply`, the self-check, `--dry-run` and `--check`.
- The configuration is edited through the comment-keeping JSON edit in `services/hooks/json-edit.ts`.
- `tests/services/install-planner.test.ts` (locked) builds full `InstallState` and `InstallAnswers` literals, and `bun check` is an invariant, so a new field must be optional.

**The shell hook.** `services/hooks/shell-policy.ts` denies the people-only actions (`ari approve` in every mode, `ari memory --restore`, and the people-only words of older versions) with a reason that asks a person to run them; `tests/hooks/people-only.test.ts` pins the denied and allowed forms.

**What the signing task provides:**
- `services/decisions/`:
  - `signingSetup(root)`: `{ program, programScope, keyFile, principal, publicKey, fingerprint }` or a reason, including a refusal of a `gpg.ssh.program` from the repository's own git config;
  - `readAllowedSigners`;
  - `ALLOWED_SIGNERS_PATH`;
  - the namespace `ari-decision`.
- `decisions.signing` in the configuration, and the requirement of OpenSSH 8.8 or later.

**Test fixtures.** They isolate the global git configuration (`GIT_CONFIG_GLOBAL` points at a fixture file, `GIT_CONFIG_NOSYSTEM=1`), so no test sees the developer's signing key unless the test configures one.

**Knowledge entries consulted:**
- ariadne-s-editjson-and-cli-core: the config edit must go through ariadne's `editJson`, which keeps JSONC comments, not cli-core's `updateJson`.
- ari-covers-the-run-loop-task: setup stays a local, file-based step; ari does not generate or upload keys.
- no-source-or-test-file-may: the doctor check and the install target are new modules, not additions to `run.ts` or `planner.ts`.

## Options
<!--
Two or more ways to solve the problem, each with what it costs.
-->
1. **A doctor check, plus an opt-in install target `--signing` that only a person at a terminal can apply, and that an interactive install offers only when git can already sign with SSH.**
   - **Cost:** the doctor's healthy repository gains one warning until signing is on, which is the owner's wish. The install surface also gains a flag and a target, and the shell hook one more people-only form.
2. **Generate a key in `ari install`.**
   - **Cost:** ari would hold private key material and choose key types for people. Hardware keys need their own tools anyway. Rejected.
3. **Turn signing on by default in new installs.**
   - **Cost:** every repository breaks for people without SSH signing, and every older ari breaks on its configuration. The owner chose off by default.

## Decision
<!--
The option you chose, and why it beats the others.
-->
Option 1.

### The doctor check
A new module `services/doctor/signing.ts` holds `checkSigning(root, config)`, named `decision signing`. `configured()` runs it right after `trust`, and `REPOSITORY_ONLY` and `NEEDS_CONFIGURATION` list it right after `trust`, so the skipped lists say it was skipped.

**When `decisions.signing` is absent or `"off"`,** it warns:
- detail: `decisions.signing is off: an agent that edits .ari/tasks can forge approvals, answers and accepted contracts`;
- hint: `ari install --signing`.

**When it is `"required"`,** it fails only on problems of the repository, which break signing for everyone:
- `.ari/allowed_signers is missing`, or `line <n> of .ari/allowed_signers cannot be read`. The hint is `ari install --signing`.
- `ssh-keygen is not on an absolute PATH entry`, found with `Bun.which("ssh-keygen", { PATH: absolute entries })`. The hint is `Install OpenSSH 8.8 or later`.

Problems of this person on this machine are warnings, so a teammate who never approves anything still gets a green doctor:
- `you cannot record decisions here: <reason>` with the reason that `signingSetup` gives, a repository-local `gpg.ssh.program` included. The hint is `git config --global gpg.format ssh && git config --global user.signingkey <key file or key::...>`.
- `you cannot record decisions here: .ari/allowed_signers lists no key for <email> in the namespace ari-decision`, when no line has that principal with that public key and a `namespaces` option that includes `ari-decision` or no `namespaces` at all. The hint is `ari install --signing`.

**When it passes those,** it warns or passes on the key type:
- a key type other than `sk-ssh-ed25519@openssh.com` or `sk-ecdsa-sha2-nistp256@openssh.com` warns:
  - detail: `your signing key (<type>) needs no touch, so any process running as you, an agent included, can sign with it`;
  - hint: `Use an sk- key, or add the key to ssh-agent with 'ssh-add -c' so each use is confirmed`;
- otherwise it passes with `signs as <email> with <type> <fingerprint> through <program> (<scope> git config)`, so a person sees which program signs and where that setting comes from.

The check reads files and git config only. It never writes, and it does not start `ssh-keygen` (only `Bun.which`).

`tests/cli/doctor.test.ts` gains `decision signing` in its pinned lists, and `tests/cli/local-knowledge.test.ts` in its skipped list. The healthy repository now reports that one warning (`summary.warn: 1`, and only that check not ok). This is the intended change, because a healthy repository without signing is one whose decisions can be forged.

### The install target
A new module `services/install/signing.ts`:
- **`TargetKind`** gains `"signing"`.
- **The flag `--signing`:** `Require signed decisions: set decisions.signing to required and list your SSH signing key in .ari/allowed_signers`. Like `--git-hooks`, given alone it is a layer that plans only its own target.
- **`planSigning(root, state)`** returns one target row:
  - files `.ari/config.json` and `.ari/allowed_signers`;
  - action `create`, `update` or `unchanged`;
  - or `blocked`, with the reason of `signingSetup` and the hint naming the git settings.
  - The row's detail says that ari 0.10 rejects a configuration with `decisions`, so every copy of ari must be upgraded first.
- **`applySigning`:**
  - sets `decisions.signing` to `"required"` with `editJson`;
  - appends `<email> namespaces="ari-decision" <type> <base64>` (plus the key comment when there is one) to `.ari/allowed_signers`, creating it when it is missing, unless a line already has the same principal and key.
- **Flags:** `--dry-run` shows the row, `--check` fails on it when it is not `unchanged`, and a second run reports it `unchanged`.
- **Types:** any field added to `InstallState` (for example the signing setup) or `InstallAnswers` (for example `signing`) is optional, and absent means no signing, so the locked planner test's literals still type-check.

**Only a person applies it.** `.ari/allowed_signers` is the root of trust for decisions, so:
- `--signing` without `--dry-run` or `--check` fails with `Exit` tag `InstallSigningNeedsTerminal` unless stdin and stdout are terminals, before anything is written: `ari install --signing lists a signing key that CI trusts, so a person runs it in a terminal`;
- `--signing` with `--yes` is a usage error (exit 2): `--signing needs your confirmation; drop --yes`;
- on a terminal it applies only after the visual install's own confirmation of the plan;
- `services/hooks/shell-policy.ts` adds `ari install --signing` (and `ariadne install --signing`, wherever the flag stands) to the people-only actions, with the reason `'ari install --signing' chooses whose signatures CI trusts; ask a person to run it`. Every other `ari install` form stays allowed.

**Asking.** `commands/install-prompts.ts` asks `Require a signature on people's decisions?` (default no), and explains in one line that git's SSH signing key will be listed in `.ari/allowed_signers`. It asks only when:
- the install is interactive;
- `signingSetup(root)` succeeds;
- `decisions.signing` is not already `"required"`.

`--yes` and `unattendedAnswers` never enable signing. Every existing prompt sequence, plan and summary is therefore unchanged in tests, whose git has no signing key.

### Documentation and tests
**Documentation:**
- `docs/reference.md` documents the doctor check, `ari install --signing` with its plan row, its terminal rule and its refusals, and the people-only list.
- `docs/design.md` Security mentions the presence warning and why only a person sets up the allowed signers.
- The README's setup table gains `ari install --signing`.
- `packages/ariadne/AGENTS.md` lists `ari install --signing` among the people-only actions that the shell hook denies.

**Tests:**
- `tests/cli/doctor-signing.test.ts`:
  - signing off;
  - signing required with a missing file, an unreadable line and no `ssh-keygen` (fail);
  - no git signing setup, a repository-local `gpg.ssh.program` and an unlisted key (warn);
  - an ed25519 key (warn);
  - a fake `sk-` public key in the allowed signers with a matching `key::` literal in git (pass, naming the fingerprint and the program's scope), without starting `ssh-keygen`;
  - doctor writes nothing.
- `tests/cli/install-signing.test.ts`:
  - `--signing` in a pseudo-terminal with an ed25519 test key configured in the fixture's git;
  - `--signing` with piped stdio (refused, nothing written) and with `--yes` (exit 2);
  - refusal without `gpg.format ssh`;
  - `--dry-run` and `--check` with piped stdio;
  - a second run unchanged;
  - JSONC comments kept;
  - the interactive question in a pseudo-terminal, offered only with a signing key.
- `tests/hooks/people-only.test.ts` gains the denied `install --signing` forms and keeps `install --yes` and the other install forms allowed.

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
- a new `services/doctor/signing.ts`, plus the wiring in `services/doctor/run.ts`, `commands/doctor.ts` and `commands/doctor-render.ts` if rendering needs it;
- a new `services/install/signing.ts`, plus the planner, answers, apply and types under `services/install/`;
- `commands/install.ts`, `install-prompts.ts`, `install-render.ts` and `install-check.ts`;
- `services/decisions/`, reused and possibly extended with a line formatter;
- `services/hooks/json-edit.ts`, reused, and `services/hooks/shell-policy.ts`, for the people-only form;
- the two new test files, the pinned lists in `tests/cli/doctor.test.ts` and `tests/cli/local-knowledge.test.ts`, `tests/hooks/people-only.test.ts` and shared helpers;
- the reference, the design document, the README, `packages/ariadne/AGENTS.md` and `SECURITY.md`.

**Leaves alone:**
- `ari uninstall`: removing signing is a manual edit, documented as such;
- key generation;
- signing and verification themselves.

The existing install suites and the signing task's suites are locked.

## Risks and open questions
<!--
What could go wrong and what you could not settle; write None if nothing.
-->
- **A permanent warning:** the doctor warning shows in every repository that has not turned signing on. That is the owner's choice. If it proves noisy, a later change could let a repository say `"off"` explicitly to silence it, but this design warns for both absent and `"off"`, as the owner asked.
- **Agent confirmation is invisible:** doctor cannot see whether an ssh-agent key was added with `-c`, so a confirming agent with a non-`sk` key still warns. The hint names both remedies.
- **The terminal rule is a speed bump:** an agent that fakes a terminal and gets past the shell hook can still run `ari install --signing`; the change to `.ari/allowed_signers` then shows in the pull request, where the signing task's `configChanges` details name the added key and CODEOWNERS can require a person's review.
- **Upgrading other copies:** writing `decisions` makes ari 0.10 reject the configuration. The install plan row says so in its detail, so a person sees it before applying.
