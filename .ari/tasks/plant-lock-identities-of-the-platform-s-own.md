---
title: "Plant lock identities of the platform's own kind in the sisyphus tests"
pack: "basic"
scope:
  - sisyphus/src/platform/process_lock/process_lock_tests.blood
  - sisyphus/src/services/ledger/handle_more_tests.blood
lock:
  - packages/**
  - sisyphus/src/platform/process_lock/process_lock.blood
depends: [move-the-blood-sisyphus-onto-clikit-and-the]
criteria:
  - id: "AC-1"
    text: "The two fixtures that plant a lock of this live process with another start use one shared helper, which turns a process identity into a different one of the same kind that the lock format accepts; a unit test covers it for the `linux` and the `ps` form, so a macOS run covers both"
    checks: [fixtures, lock]
  - id: "AC-2"
    text: "The lock and ledger tests pass with their expectations unchanged, and the lock itself does not change"
    checks: [lock, ledger]
checks:
  fixtures:
    run: "! grep -rnE 'not the real start|stale-process-identity' sisyphus/src && [ \"$(grep -rn 'restarted_identity(started)' sisyphus/src | wc -l)\" -ge 2 ]"
    expect: pass
    timeout: 60
  lock:
    run: "sh sisyphus/scripts/test.sh -k 'lock:'"
    expect: pass
    timeout: 1200
  ledger:
    run: "sh sisyphus/scripts/test.sh -k 'ledger:'"
    expect: pass
    timeout: 1200
invariants: []
budget:
  attempts: 3
---
CI ran the suite on Linux for the first time and two tests failed there. Both plant a lock that names this live process with a start it does not have, to stand for a reused pid, and both spell that start as macOS does.

- A Linux identity is `linux:<boot id>:<ticks>`, so `linux:not the real start` is malformed metadata, and the lock is refused instead of recovered.
- A `ps:` identity on Linux is of another kind, so liveness is unknown, and the lock is refused as well.

The product is right in both cases. The helper keeps the kind and the boot id, and changes the tick count or the text.
