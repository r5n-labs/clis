---
title: "Refuse secrets and personal data in committed memory"
pack: "autonomous"
scope:
  - packages/ariadne/src/domain/**
  - packages/ariadne/src/services/privacy-guard.ts
  - packages/ariadne/src/services/knowledge.ts
  - packages/ariadne/src/services/documents.ts
  - packages/ariadne/src/services/workflow.ts
  - packages/ariadne/src/services/gates.ts
  - packages/ariadne/src/services/sleep-*.ts
  - packages/ariadne/src/services/memory-import/**
  - packages/ariadne/src/services/claude-memory/**
  - packages/ariadne/src/commands/**
  - packages/ariadne/tests/**
  - packages/ariadne/docs/design.md
  - packages/ariadne/docs/reference.md
  - packages/ariadne/README.md
  - SECURITY.md
  - .ari/designs/refuse-secrets-and-personal-data-in-committed-memory.md
lock:
  - packages/ariadne/tests/cli/import-candidates.test.ts
  - packages/ariadne/tests/cli/import-apply.test.ts
  - packages/ariadne/tests/cli/import-surface.test.ts
  - packages/ariadne/tests/cli/import-undo.test.ts
  - packages/ariadne/tests/cli/local-knowledge.test.ts
  - packages/ariadne/tests/cli/privacy-local-copies.test.ts
  - packages/ariadne/tests/cli/privacy-local-stages.test.ts
  - packages/ariadne/tests/domain/local-echo.test.ts
  - packages/ariadne/tests/domain/record-local-ids.test.ts
  - packages/ariadne/tests/domain/record.test.ts
  - packages/ariadne/tests/cli/approve.test.ts
  - packages/ariadne/tests/cli/task.test.ts
  - packages/ariadne/tests/cli/design.test.ts
  - packages/ariadne/tests/cli/workflow.test.ts
  - packages/ariadne/tests/memory/note.test.ts
  - packages/ariadne/tests/services/runner.test.ts
  - packages/ariadne/tests/services/workflow.test.ts
depends:
  - refuse-copies-of-local-knowledge-on-every-committed
criteria:
  - id: "AC-1"
    text: "scanPrivacy (domain/privacy.ts) takes a mode, import (the default, used by the import candidates and committed import entries) or commit (used by the guard and the redaction), and in both modes also flags, as token: a name or quoted key that ends with a secret keyword (token, secret, secret key, secret key base, password, passwd, pwd, passphrase, api key, access key, private key, client secret, credential or credentials, in any case and with _ or - between words) followed by =, : or => and a value that is not a placeholder, not a type name in annotation context (followed by |, ;, ,, ), >, [], } or the end of a code span), not a version, not a path or URL without credentials, not a plain number unless the keyword is a password, passwd, pwd or passphrase, and that holds a digit or is at least 12 characters long; the keyword (password, passphrase, passwd, secret, token, api key) followed by is or was and a value of at least 8 characters holding a letter and a digit that is not a version; a name ending with a keyword followed by white space and a key-like value of at least 20 characters holding a letter and a digit; credentials in a URL whose host is not loopback or localhost and whose password is not a placeholder; Stripe secret and restricted keys, Google API keys, Slack app tokens, every xox token kind and incoming webhooks, Discord webhooks, AWS temporary keys and SendGrid keys; a Bearer value of at least 6 characters with a digit, or of at least 20; as home-path a /Users/<name> or /home/<name> without a trailing slash; and as the new flag phone a +-prefixed international number of 8 to 15 digits; it no longer flags loopback, unspecified or documentation IP addresses, hosts under cluster.local, or a home path whose user segment is a placeholder or a generic or service user (user, username, runner, me, you, shared, node, bun, ubuntu, ec2-user, vscode, circleci, linuxbrew, app); commit mode first folds each line (NFKC, default-ignorable code points removed), flags an internal-suffix host only when one of its labels holds a digit or hyphen, it has at least three labels, it follows @ or // or it precedes :<port>, and skips git@<host>: remotes and e-mail addresses at reserved example or test domains; every sample of the memory review's privacy-scan reproduction except the ~ path, the /root path, the host with a public suffix and the bare hex is flagged in both modes, those four stay unflagged, the POSITIVE and NEGATIVE lines of import-candidates.test.ts raise exactly the flags they raise today in import mode, a PascalCase passphrase after a password key on its own line is flagged, and none of the false-positive corpus is flagged in commit mode (token counts and limits such as max_tokens: 128000, estimatedTokens, input_tokens and TOKEN_LIMIT=100000, tokenizer names, credential.helper=manager-core, resetPasswordUrl and secretName values, apiKeyHeader names, the token is HttpOnly, the token is GitHub's, the session token is JWT-signed, the Bun pin is v1.4.10, code members such as guard.local and context.local, a git@github.com: remote, an address at example.com, and /home/node, /home/ubuntu and the other service users)"
    checks: [privacy-scan, import-unchanged]
  - id: "AC-2"
    text: "Every path that the local-copy guard refuses (ari note, ari note --global with its scope, ari approve <id> --answer, ari approve <id> --contract --reason, ari task --new with its title, labels and scope, contract text at --ready, --start and approve --contract, sleep proposal entries, committed import entries, the design gate and the check of changed .ari files in every stage) also refuses text that the commit-mode scan flags, after the local-copy check and only when it found nothing: the commands exit 1 with _tag PrivateDataRefused, a message of the form '<where> holds <descriptions with line numbers>; it would be committed' and a hint that points private facts to ari note --local and keeps tokens out of ari, and write nothing, so no secret reaches a record, a knowledge file, a task id or a slug; proposals list the problem (imports keep their current wording and import mode); a gate adds one detail per flagged line of a file only when that file has no local-copy detail; no option overrides the refusal; ari note --global 'CI uses token=<a GitHub-shaped token built at run time>' exits 1 and leaves .ari/knowledge unchanged; ari task <id> --block never refuses: it records the question with flagged matches redacted, exits 0 and adds the kinds to withheld"
    checks: [privacy-secrets, local-unchanged, workflow-unchanged, package-suite]
  - id: "AC-3"
    text: "redactPrivate (domain/privacy.ts, commit mode) replaces every flagged match with <redacted KIND> (KIND being the flag name) and every home directory prefix with ~; domain/record.ts committedText applies it after the local redaction to every gate summary, detail and check output tail of lastFailure (recordFailure, recordWaiting) and of evidence (recordStageSuccess), and to the question and history detail that block() writes, so a failing check that prints a token or a home path leaves only the redacted form in the committed record; the runner's outcome, check commands, exit codes and output hashes are unchanged"
    checks: [record-redaction, privacy-secrets, workflow-unchanged]
  - id: "AC-4"
    text: "docs/design.md (the privacy part of Memory and the Security section), docs/reference.md (the privacy flags including phone, the two modes, the refusals, the PrivateDataRefused tag, the --block redaction and the redaction of record text) and README.md (the paragraph on tokens and credentials, and the flag list of the import steps) describe the scan's kinds, its exemptions, the commit-mode exemptions, the paths it guards, the redaction, and what it does not catch (bare hex and base64 without a keyword, ~ and /root paths, hosts with public suffixes, two-label internal hosts without a digit or hyphen in commit mode, paraphrases); SECURITY.md says that committed memory is scanned and record text is redacted; the command drift test passes"
    checks: [drift, privacy-secrets]
checks:
  privacy-scan:
    run: bun test packages/ariadne/tests/domain/privacy-scan.test.ts --timeout 30000
    expect: pass
    timeout: 300
  privacy-secrets:
    run: bun test packages/ariadne/tests/cli/privacy-secrets.test.ts --timeout 30000
    expect: pass
    timeout: 600
  record-redaction:
    run: bun test packages/ariadne/tests/domain/record-redaction.test.ts --timeout 30000
    expect: pass
    timeout: 300
  import-unchanged:
    run: bun test packages/ariadne/tests/cli/import-candidates.test.ts packages/ariadne/tests/cli/import-apply.test.ts packages/ariadne/tests/cli/import-surface.test.ts packages/ariadne/tests/cli/import-undo.test.ts --timeout 30000
    expect: pass
    timeout: 600
  local-unchanged:
    run: bun test packages/ariadne/tests/cli/local-knowledge.test.ts packages/ariadne/tests/cli/privacy-local-copies.test.ts packages/ariadne/tests/cli/privacy-local-stages.test.ts packages/ariadne/tests/domain/local-echo.test.ts packages/ariadne/tests/domain/record-local-ids.test.ts packages/ariadne/tests/domain/record.test.ts --timeout 30000
    expect: pass
    timeout: 900
  workflow-unchanged:
    run: bun test packages/ariadne/tests/cli/approve.test.ts packages/ariadne/tests/cli/task.test.ts packages/ariadne/tests/cli/design.test.ts packages/ariadne/tests/cli/workflow.test.ts packages/ariadne/tests/memory/note.test.ts packages/ariadne/tests/services/runner.test.ts packages/ariadne/tests/services/workflow.test.ts --timeout 30000
    expect: pass
    timeout: 900
  package-suite:
    run: bun test --parallel packages/ariadne/tests --timeout 30000
    expect: pass
    timeout: 1800
  drift:
    run: bun test packages/ariadne/tests/cli/command-drift.test.ts --timeout 30000
    expect: pass
    timeout: 300
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 4
---
The privacy scan that guards imports misses common secrets (keyword assignments with prefixes or quotes, "password is", Stripe, Google and Slack keys, webhooks, URL credentials, short bearer tokens), home paths without a trailing slash and phone numbers, and it runs on imports only: `ari note --global "CI uses token=<token>"` exits 0 and writes the token into a committed file and into its name. Applied as is to designs and notes, it would also refuse ordinary engineering text: code members that end in an internal suffix, SSH remotes, addresses at reserved example domains and service users' home directories. This task extends the scan in `domain/privacy.ts` with a keyword rule that only matches names ending in a secret keyword and values that look like secrets, keeps the import corpus exactly as it is in an import mode, adds a commit mode with the exemptions that design prose needs, plugs the commit mode into the guard of the previous task so every committed write path refuses flagged text with `PrivateDataRefused`, and redacts flagged text in what a block question, a failing check or a gate puts into a record.

The design is `.ari/designs/refuse-secrets-and-personal-data-in-committed-memory.md`. A reviewer verifies it with `tests/domain/privacy-scan.test.ts` (every sample of the review's scan reproduction in both modes, the positive cases, and a false-positive corpus that holds every line the critique found), `tests/cli/privacy-secrets.test.ts` (the review's secret-note reproduction and every path refusing or, for `--block`, redacting, with fake secrets assembled at run time so no test file holds a literal one), and `tests/domain/record-redaction.test.ts`. The locked import and local-tier suites prove that the existing flags, messages and counts did not move, and the package suite proves that no fixture of another test trips the new gate check.
