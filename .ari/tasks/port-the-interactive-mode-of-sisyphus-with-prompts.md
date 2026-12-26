---
title: "Port the interactive mode of sisyphus with prompts in clikit"
pack: "basic"
scope:
  - clikit/**
  - sisyphus/**
  - docs/blood-layout.md
  - atlas/AGENTS.md
  - AGENTS.md
lock:
  - packages/**
depends: [move-the-blood-sisyphus-onto-clikit-and-the, plant-lock-identities-of-the-platform-s-own]
criteria:
  - id: "AC-1"
    text: "`clikit/src/prompt/` asks a confirm, a text, a select and a multiselect question on stderr: keys, state changes and frames are pure and tested without a terminal; a session test shows raw mode is left on an answer, a cancel, a failure, a signal and end of input; long lists scroll, a narrow terminal and NO_COLOR are respected, and control characters in any text are escaped"
    checks: [prompt, clikit]
  - id: "AC-2"
    text: "At a terminal sisyphus asks what the TypeScript command asks: the `-i` menu, the init form and overwrite question, the stone picker, the version pickers, message, description and confirmation, the confirmation of `--from-pr`, and the consent of a release and of a publish. Each is covered through a pseudo-terminal, a cancel exits 0 and changes nothing, keys typed before a consent question do not answer it, and the terminal has its old mode afterwards, also after SIGINT, SIGTERM and SIGHUP"
    checks: [terminal]
  - id: "AC-3"
    text: "Git may ask for credentials at a terminal exactly when TypeScript lets it: not with `--yes`, not under CI, and not without a terminal"
    checks: [terminal]
  - id: "AC-4"
    text: "Outside a terminal and with `--json` nothing is asked and the commands behave as before; atlas does not change"
    checks: [sisyphus, atlas]
  - id: "AC-5"
    text: "No row of `sisyphus/docs/changes-from-ts.md` says a prompt is missing; the guides name the new files; `blood check` and `blood lint` report nothing, and every `.blood` file stays under 1000 lines"
    checks: [docs, check, lint]
checks:
  prompt:
    run: "sh clikit/scripts/test.sh -k 'clikit: prompt'"
    expect: pass
    timeout: 1200
  clikit:
    run: sh clikit/scripts/test.sh
    expect: pass
    timeout: 1200
  terminal:
    run: "sh sisyphus/scripts/test.sh -k 'terminal:'"
    expect: pass
    timeout: 1800
  sisyphus:
    run: sh sisyphus/scripts/test.sh
    expect: pass
    timeout: 3600
  atlas:
    run: sh atlas/scripts/test.sh
    expect: pass
    timeout: 1800
  docs:
    run: "! grep -nE 'no prompt library|not available in this build|never opens|never asks' sisyphus/docs/changes-from-ts.md && ! grep -rn 'not available in this build' sisyphus/src && grep -q 'prompt/' docs/blood-layout.md && grep -q 'clikit.Console' sisyphus/AGENTS.md && ! find sisyphus/src clikit/src atlas/src -name '*.blood' -exec wc -l {} + | awk '$2 != \"total\" && $1 >= 1000 { print; found = 1 } END { exit !found }'"
    expect: pass
    timeout: 60
  check:
    run: "out=$(~/.blood/bin/blood check 2>&1); status=$?; printf '%s\\n' \"$out\" | tail -n 30; [ \"$status\" = 0 ] && printf '%s\\n' \"$out\" | tail -n 1 | grep -qx 'ok: check'"
    expect: pass
    timeout: 1200
  lint:
    run: "out=$(~/.blood/bin/blood lint 2>&1); status=$?; printf '%s\\n' \"$out\" | tail -n 30; [ \"$status\" = 0 ] && printf '%s\\n' \"$out\" | tail -n 1 | grep -qx 'ok: 0 lint findings'"
    expect: pass
    timeout: 1200
invariants:
  - "bun check"
  - "bun biome check"
  - "bun run lint:size"
budget:
  attempts: 3
---
The TypeScript sisyphus asks questions at a terminal; the Blood port refuses instead, because Blood had no prompts. This adds them to clikit, general enough for the other CLIs, and asks every question of the TypeScript command.

- The renderer is written by hand. A minimal list on `pkg/tui` adds about 550 KB to a release binary of 2.3 MB, six locked packages and an environment grant; raw mode and signals alone add about 34 KB.
- A question needs a terminal on stdin, stdout and stderr. The first two are TypeScript's rule; stderr is where Blood draws, so that stdout stays the result.
- Every question starts from an empty input queue. That is what keeps a key typed early from answering a consent question, and one rule for all questions is easier to trust than a rule for some.
- Ctrl-C and Esc cancel with exit 0, as cli-core does. A signal from outside ends the command with 128 plus its number, after the terminal is restored and locks are released.
- The look differs from clack on purpose; the questions, choices, defaults and conditions do not.
