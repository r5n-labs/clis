---
title: "Port hydra to Blood: runner provisioning"
pack: "basic"
priority: "high"
labels: ["blood-port", "hydra"]
scope: ["hydra/**"]
lock:
  - packages/hydra/**
  - packages/core/**
  - workspace.blood
  - package.lock
depends: []
criteria:
  - id: "AC-1"
    text: "The lock of a runner is the TypeScript one of packages/hydra/src/providers/runner-lock.ts: `.hydra.lock` in the runner's directory with the holder's pid and a random id, visible only once it is complete, waited for up to 15 s, broken under a guard named after the judged file when its holder is gone or started after the file was written, and removed on release only by its owner; a lock that stays held fails `RunnerLocked` with the TypeScript message. A TypeScript Hydra and this one exclude each other on it"
    checks: [locks]
  - id: "AC-2"
    text: "Every lock file and lock directory of Hydra is taken, judged, broken and released in hydra/src/services/lock_file.blood; no other source file names one or its guards"
    checks: [locks, confined]
  - id: "AC-3"
    text: "The host's processes are read once per decision with `ps`, and a runner's own ones are recognised by its directory as packages/hydra/src/providers/processes.ts recognises them: absent, dead, recycled and alive pid files, processes of other runners with a longer name, runners reached through a symbolic link, and process groups without a pid file"
    checks: [runners]
  - id: "AC-4"
    text: "Start launches `bash <directory>/run.sh` in a session of its own with only the allowlisted variables and writes `.pid`, does nothing for a runner that runs, adopts one untracked process group, and refuses two (`RunnerUntracked`) and a runner that is not provisioned (`RunnerNotProvisioned`). Two starts at once launch one runner. Stop sends SIGTERM to the runner's process groups and never to a process that only took over its pid, waits up to 30 s for every process of the runner to exit, removes only the `.pid` it read, and otherwise fails `RunnerStillStopping`"
    checks: [runners]
  - id: "AC-5"
    text: "The download reads the latest actions/runner release, fetches its archive with curl into a private staging directory, refuses one whose SHA-256 is not the digest GitHub lists for it, unpacks and checks it, and publishes it under the TypeScript lock directory by a rename, so shared/github/<version> is complete or not there; a complete version is used again without a download, and a failure leaves no staging directory"
    checks: [runners]
  - id: "AC-6"
    text: "A runner is registered at most once: its directory is claimed by an exclusive mkdir (`RunnerDirectoryExists`), config.sh runs once with the TypeScript arguments and gets the registration token only through its environment, a directory without `.runner` is removed after a failure and one with it is kept and recorded, and no failure holds a token. The runner's files, links, modes and hook files are those the TypeScript provider makes, compared with a recording of it"
    checks: [runners]
  - id: "AC-7"
    text: "Removal asks for the removal token before it stops the runner, keeps the files when config.sh fails (`RunnerDeregistrationFailed`), and refuses a runner without `.runner` that GitHub still lists (`RunnerStillRegistered`); update replaces the runner's files, and job hooks and `.env` are rewritten only when they change. A runner id that leaves the runners directory is refused (`RunnerIdInvalid`)"
    checks: [runners]
  - id: "AC-8"
    text: "The job hook scripts, the merge of `.env` and the state of the hooks are byte for byte those of the TypeScript code for the recorded settings"
    checks: [runners]
  - id: "AC-9"
    text: "Cleanup deletes only what the TypeScript code deletes: logs older than the limit except the newest of each kind, the content of `_work` of runners that do not run, and shared versions that are neither the newest nor linked from a runner's directory, recorded or not; it keeps every version when a runners directory cannot be read, and a dry run deletes nothing"
    checks: [runners]
  - id: "AC-10"
    text: "The tests start only processes of their own below a temporary directory, end each by its recorded pid after checking it again, and reach neither the network, the user's Hydra home, a real runner, launchd nor systemd"
    checks: [runners, all]
  - id: "AC-11"
    text: "hydra/docs/changes-from-ts.md lists every difference of this slice with its reason, and hydra/AGENTS.md describes the new modules"
    checks: [guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  locks:
    run: "sh hydra/scripts/test.sh -k lock:"
    expect: pass
    timeout: 900
  runners:
    run: "sh hydra/scripts/test.sh -k runner:"
    expect: pass
    timeout: 1200
  all:
    run: sh hydra/scripts/test.sh
    expect: pass
    timeout: 1800
  confined:
    run: "test -z \"$(grep -rlE '[.]hydra[.]lock|[.]break-|[.]lock\\\"' hydra/src --include='*.blood' | grep -vE '/lock_file(_tests)?[.]blood$|_tests[.]blood$')\""
    expect: pass
    timeout: 30
  guides:
    run: grep -q "services/runners" hydra/AGENTS.md && grep -q "config.sh" hydra/docs/changes-from-ts.md && grep -q "SHA-256" hydra/docs/changes-from-ts.md
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
Third slice of the Blood port of Hydra: what packages/hydra/src/providers does for a runner, from the download to the cleanup, and the recording of a new runner from packages/hydra/src/commands/provision.ts. The commands themselves with their output and concurrency, the supervisor, the service install, alerts, the DNS checks of `hydra doctor` and packaging follow in later tasks.

It builds on `port-hydra-to-blood-the-github-api` (requests, tokens and the runners API) and on `port-hydra-to-blood-package-home-and-config`, which is finished but blocked on a person's decision and therefore not listed under `depends`. From that one it uses `domain/config.blood`, `domain/job_hooks.blood`, `domain/home.blood`, `services/records.blood`, `services/config_store.blood`, `platform/child.blood` and `services/lock_file.blood`.

The open decision about the locks may still change their protocol, so all of it, the new lock of a runner and the lock directory of a download included, stays in `services/lock_file.blood` and its tests; the other modules only take and release locks through it.

The TypeScript Hydra compares no checksum of the runner archive. GitHub's answer for the release now lists a digest for each file, so this slice checks it when it is there.

Verify with `sh hydra/scripts/test.sh -k runner:` and `-k lock:`. To compare with TypeScript again, run `sh hydra/scripts/record.sh <checkout> -k runner:`, which needs Bun and packages/hydra and runs the provider against stand-in programs in a temporary directory.
