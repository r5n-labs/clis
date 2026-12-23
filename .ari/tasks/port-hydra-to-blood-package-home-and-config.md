---
title: "Port hydra to Blood: package, home and config"
pack: "autonomous"
priority: "high"
labels: ["blood-port", "hydra"]
scope:
  - hydra/**
  - workspace.blood
  - .ari/designs/port-hydra-to-blood-package-home-and-config.md
lock:
  - packages/hydra/**
  - packages/core/**
depends: []
criteria:
  - id: "AC-1"
    text: "A Blood package lives at the repository root in `hydra/`, laid out as docs/blood-layout.md says: `hydra/package.blood` declares `name: \"hydra\"`, `version: \"3.0.0\"`, `entry: \"hydra.main\"`, `src: \"src\"`, `ffi: Ffi {}` and the workspace dependency on `clikit` by path, and `workspace.blood` lists `hydra` in `members`; every file under `hydra/src/` uses namespace `hydra` and stays under 1000 lines; `blood check` and `blood lint` pass; `hydra/scripts/test.sh` builds `hydra/.build/hydra` and runs `blood test hydra` with `HYDRA_BIN` naming that binary, passing its own arguments on (such as `-k config:`); `hydra/.gitignore` ignores `.blood/` and `.build/`; `packages/hydra` and `packages/core` stay byte for byte"
    checks: [blood, all]
  - id: "AC-2"
    text: "The home is resolved as packages/hydra/src/home.ts resolves it: `--home <path>` or `--home=<path>` anywhere before `--`, removed from the arguments the command sees; then `HYDRA_HOME`; then `$HOME/.hydra`; a second `--home` exits 2 with `_tag` `UsageError` and `--home can only be provided once`; a `--home` without a value, or followed by a word starting with `-`, exits 2 with `--home needs a directory`; a relative `--home` or `HYDRA_HOME` exits 2 with `<source> must be an absolute path: <value>` and the hint `Pass --home <absolute path> or set HYDRA_HOME`; an absolute home is normalised; the state paths are `config.json`, `runners`, `shared`, `supervisor` and `alerts` inside it"
    checks: [home]
  - id: "AC-3"
    text: "`config.json` is read strictly with the messages of packages/hydra/src/config/load.ts, fields.ts and alert-schema.ts: a missing file is the empty configuration `{ profiles: {} }`; a file that is not valid JSON or not an object fails with exit 1 and the hint `Repair <config path> or select another home with --home; hydra doctor lists the homes it finds`; every rule of a profile (`url`, `name` as a path segment, `directory`, `os` `osx` or `linux` and `provider` `github` with `Hydra supports only github on osx and linux`, `labels`, `runnerGroup`, `numberOfMachines` as a positive safe integer, `overwrite` and `run` accepted and ignored, `jobHooks` as an object), of a runner record (`id` as a path segment, `profile`, `directory`, the optional strings `name`, `url` and `createdAt`, `provider`, `agentId` as a positive integer, `desired` as `running` or `stopped`), of `defaultProfile`, of the `cleanup` section, of `credentials` (`mode` `app` or `gh`, only that mode's keys, a positive `appId` and `installationId` and an absolute `privateKeyPath`) and of `alerts` (a webhook file, or a bot token file with a channel id of 16 to 20 digits, or a command `argv` of 1 to 32 strings of at most 1024 characters without control characters whose first is an absolute path; at least one sink; no other key) fails with the TypeScript message, such as `profiles.main.os is missing; expected osx or linux; Hydra supports only github on osx and linux`, `runners[0].agentId must be a positive GitHub runner id` and `alerts.discord.webhookFile is not a setting of a Discord sink`"
    checks: [config]
  - id: "AC-4"
    text: "A relative profile or runner `directory` resolves against the directory that holds the home when the home is named `.hydra`, and against the home itself otherwise, as resolveStatePath does"
    checks: [config]
  - id: "AC-5"
    text: "Saving changes one top-level key of `config.json`: it reads the file again, replaces that key's value, keeps every other key, its value and its position unchanged, appends a new key at the end, and writes two-space JSON with a final newline through a temporary file renamed into place, while it holds an exclusive `flock` on `config.json.lock`; a save over a file that cannot be read or parsed fails with `Cannot overwrite unreadable config at <path>` and leaves the file unchanged; writing `profiles` writes each profile's `directory` as an absolute path, and unknown keys inside a profile or a runner record survive a save"
    checks: [config]
  - id: "AC-6"
    text: "Runner records change only through one update that holds an exclusive `flock` on `runner-records.lock` in the home, reads `config.json` again inside the lock and changes only the records it was asked to: record one (replacing the record of the same profile and id), set `desired` on named records of a profile, and drop named records; a fresh read that fails stops the update and writes nothing; a lock held by another process makes the update wait up to 10 seconds and then fail with `_tag` `ConfigLocked` and the message `Another Hydra command holds the config lock <path>`; a lock file left behind by a process that exited never blocks, because the kernel releases the lock with its holder"
    checks: [config]
  - id: "AC-7"
    text: "Job hook settings resolve as resolveJobHooks in packages/hydra/src/providers/job-hooks.ts: the defaults (DNS wait on, the four GitHub hosts, 120 seconds; workspace cleanup off, keep the tool cache), the hooks `hydra init` writes for a new profile (workspace cleanup on), and the failures `Invalid jobHooks: expected an object`, `Unknown jobHooks.dns setting: <key>` and `Invalid jobHooks.dns.hosts: expected a non-empty list of hostnames`, with hostnames of at most 253 characters matching `[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?`, each with the hint naming the profile's jobHooks in config.json"
    checks: [config]
  - id: "AC-8"
    text: "Other homes are found as home.ts finds them: a `.hydra` directory holding a regular `config.json` in the working directory (`workingDirectoryHome`) or in any of its ancestors, then the default home, excluding the home in use and duplicates, compared by normalised path and by device and inode; each carries its profile and runner counts when its config parses as an object, and the names and ids its records hold (`recordedRunnerNames`), or nothing when it cannot be read"
    checks: [home]
  - id: "AC-9"
    text: "The shared rules of packages/hydra/src/utils.ts and runner-records.ts hold: a runner name prefix starts with a letter or digit and holds only letters, digits, `.`, `_` and `-`; a runner count is a positive safe integer (`Runner count must be a positive safe integer`); a profile resolves from the positional name, then `defaultProfile`, then `default` (`Profile \"<name>\" not found` with `Known profiles: ...`), and a home without profiles fails `No profiles configured` with the hint `Run hydra init to set up a profile`; runner ids resolve to every runner when none is given, once each when one is given twice, and fail `Runner \"<id>\" not found` with `Known runners: ...`; a record whose directory is not `<profile directory>/<id>` fails with `_tag` `RunnerDirectoryMoved`"
    checks: [config]
  - id: "AC-10"
    text: "`hydra/AGENTS.md` describes the Blood workflow (the toolchain pin in `workspace.blood`, `scripts/test.sh`, test names by area prefix, the layout and the services tests substitute) and states that packages/hydra stays the released Hydra until this one ships; `hydra/docs/changes-from-ts.md` lists every deliberate difference made in this task with its reason, among them the `flock` locks that replace the lock files with stale-holder recovery"
    checks: [guides]
checks:
  blood:
    run: cd hydra && ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  all:
    run: sh hydra/scripts/test.sh
    expect: pass
    timeout: 1800
  home:
    run: "sh hydra/scripts/test.sh -k home:"
    expect: pass
    timeout: 900
  config:
    run: "sh hydra/scripts/test.sh -k config:"
    expect: pass
    timeout: 900
  guides:
    run: test -f hydra/AGENTS.md && grep -q "workspace.blood" hydra/AGENTS.md && grep -q "scripts/test.sh" hydra/AGENTS.md && grep -q "packages/hydra" hydra/AGENTS.md && grep -q "flock" hydra/docs/changes-from-ts.md
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
budget:
  attempts: 3
---
First slice of the Blood port of Hydra (packages/hydra, which stays the released CLI until this one ships): the package skeleton in `hydra/` following docs/blood-layout.md, the home and its state paths, strict reading and key-preserving saving of `config.json`, the runner records under their lock, the job hook settings and the shared profile and runner rules. Later tasks add the GitHub API through `gh api`, runner provisioning, the supervisor and service, alerts, the command shell and packaging.

The TypeScript behaviour is the specification: each Blood test names the TypeScript behaviour it pins (packages/hydra/tests/home.test.ts, startup.test.ts, runner-records.test.ts and the config cases of the other suites). Locks become kernel `flock`s on files that are never removed, so a dead holder never blocks and no stale-lock takeover is needed; that difference, and every other one, goes into hydra/docs/changes-from-ts.md.

Verify with `sh hydra/scripts/test.sh -k config:` and `-k home:`.
