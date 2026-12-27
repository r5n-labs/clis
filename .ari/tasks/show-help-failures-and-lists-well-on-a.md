---
title: "Show help, failures and lists well on a terminal"
pack: "basic"
scope:
  - clikit/**
  - atlas/src/**
  - atlas/README.md
  - sisyphus/src/**
  - sisyphus/docs/**
  - sisyphus/README.md
  - hydra/src/**
  - hydra/docs/**
  - hydra/README.md
  - argus/src/**
  - argus/docs/**
  - argus/README.md
  - ariadne/src/**
  - ariadne/docs/**
  - ariadne/AGENTS.md
lock:
  - packages/**
  - tools/**
  - sisyphus/fixtures/**
  - hydra/fixtures/**
  - argus/fixtures/**
  - ariadne/fixtures/**
depends: []
criteria:
  - id: "AC-1"
    text: "At a terminal a description of a help page goes on below its own column, one behind a command that would push all others away starts below that command, and below 60 columns every description that has no room stands below what it describes; every word of the page stays"
    checks: [clikit]
  - id: "AC-2"
    text: "Without a terminal behind stdout, and with `--json`, every program writes its help byte for byte as before: no recording of a program changes"
    checks: [clikit, recordings]
  - id: "AC-3"
    text: "A failure shows `error:` in red and its hint dimmed only when stderr is a terminal that shows colours and the answer is no JSON document; in every other case its bytes stay"
    checks: [clikit]
  - id: "AC-4"
    text: "A list shows the hint of the choice under the pointer, beside its label or in a row below when it has no room there, and the hint of a disabled choice; the frame still fits any terminal"
    checks: [clikit]
  - id: "AC-5"
    text: "`ari task`, `ari check`, `ari done` and `ari verify` show a status in its colour only at a terminal, and the browser of the memory cuts a label where TypeScript cuts it, with and without a hint"
    checks: [ariadne]
  - id: "AC-6"
    text: "`blood check` and `blood lint` report nothing"
    checks: [check, lint]
checks:
  clikit:
    run: sh clikit/scripts/test.sh
    expect: pass
    timeout: 1200
  ariadne:
    run: "sh ariadne/scripts/test.sh -k 'cli: a status' -k 'cli: only a terminal' -k 'cli: a text that is fitted' -k 'cli: the menu asks' -k 'command: a label of the browser' -k 'command: a person at a real terminal' -k 'installing: a problem stays'"
    expect: pass
    timeout: 1200
  recordings:
    run: "git diff --exit-code --stat 040dabd7 e3534885 -- sisyphus/fixtures hydra/fixtures argus/fixtures ariadne/fixtures"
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
invariants: []
budget:
  attempts: 3
---
The owner wants a better formatter. A review of what a person sees found help pages whose long lines the terminal breaks inside words, failures without any colour, and lists whose hints take the room of the labels.

One place changes each of them for all programs. `clikit.write_page` fits a finished page to the terminal, so no program builds its tables in another way and a page in a pipe stays as it is. `clikit.write_fault` colours a failure. `Select` and `SelectMany` show one hint at a time.

A reviewer reads one help page of each program at 80 and 50 columns, a failure with and without `NO_COLOR`, and the menu of one program.
