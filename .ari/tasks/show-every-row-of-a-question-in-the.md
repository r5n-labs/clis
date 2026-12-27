---
title: "Show every row of a question in the Blood prompts"
pack: "basic"
scope:
  - clikit/**
  - sisyphus/src/**/*_tests.blood
  - sisyphus/fixtures/**
  - hydra/src/**/*_tests.blood
  - hydra/fixtures/**
  - argus/src/**/*_tests.blood
  - argus/fixtures/**
  - atlas/src/**/*_tests.blood
lock:
  - packages/**
  - tools/**
  - docs/**
depends: []
criteria:
  - id: "AC-1"
    text: "A word wider than the row, such as an address or a path, is wrapped between characters by their cell width, wide characters included, so no part of a question is missing at 100, 80 and 40 columns"
    checks: [prompts]
  - id: "AC-2"
    text: "What stays after an answer or a cancel is the whole question and the whole answer, over as many rows as they need, each row inside the frame"
    checks: [prompts]
  - id: "AC-3"
    text: "A question with more rows than the terminal has room for is printed once in full before the frame, the frame keeps the rows that fit, and drawing it again leaves the rows above alone, also on a terminal of 6 rows"
    checks: [prompts]
  - id: "AC-4"
    text: "A line break in a message is shown as an escape unless the question sets `multiline`; then it starts a new row, and every other control character is still shown as an escape"
    checks: [prompts]
  - id: "AC-5"
    text: "Drawing a list again costs no more than before: the allocations grow with the number of choices and not with its square, which a counter pins and not a time"
    checks: [prompts]
  - id: "AC-6"
    text: "Questions that were not cut before look the same: no recording of sisyphus, hydra or argus changes"
    checks: [recordings]
  - id: "AC-7"
    text: "The whole `clikit` suite passes, and `blood check` and `blood lint` report nothing"
    checks: [clikit, check, lint]
checks:
  prompts:
    run: "~/.blood/bin/blood test clikit -k 'clikit: prompt'"
    expect: pass
    timeout: 1200
  clikit:
    run: sh clikit/scripts/test.sh
    expect: pass
    timeout: 1200
  recordings:
    run: "git diff --exit-code --stat 85100685 -- sisyphus/fixtures hydra/fixtures argus/fixtures"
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
The questions of `clikit` cut what they cannot fit: a long address in a question, the answer after a long question, and the rows of a question that is taller than the terminal end in an ellipsis. A person then agrees to something they cannot read. A line break in a message is drawn as an escape, so a program cannot ask over several rows either.

Constraints:

- Every program gets this without a switch. The one new field, `multiline`, only says that the caller has escaped its data itself and wants the line breaks of its message as rows. Programs put names from files into their messages, and such a name must not be able to draw rows, so the default stays.
- The keys stay below the question, and the rows of a frame still fit the terminal, because drawing again moves the cursor up over them.
- The sources of the programs do not change.

A reviewer can verify it with the tests that read the screen a question leaves on a terminal of a given size, and by asking a question with a long address on a terminal of 40 columns and 6 rows.
