---
title: "Record how each agent runs user-level hooks and skills"
pack: "autonomous"
scope: ["packages/ariadne/docs/agents-user-scope.md", "packages/ariadne/tests/cli/agents-user-scope-doc.test.ts"]
lock: ["packages/ariadne/src/**"]
depends: []
criteria:
  - id: "AC-1"
    text: "packages/ariadne/docs/agents-user-scope.md has one section each for Claude Code, Codex CLI, Gemini CLI, Cursor and GitHub Copilot CLI, and each section records the user hook file with the variable that moves it (CLAUDE_CONFIG_DIR, CODEX_HOME, GEMINI_CLI_HOME, COPILOT_HOME, none for Cursor), how the hook command string is run (which shell, or argv), how the layers combine or de-duplicate, the channel that reaches the person at session start (or that there is none), the behaviour on a non-zero exit and on a timeout, when project hooks load, the user instruction file and the user skill location, with the source URLs; the page header names the date checked, the agent version installed or the source commit read, and says which agents were checked from documentation only"
    checks: [doc]
  - id: "AC-2"
    text: "It states whether Cursor imports ~/.claude/settings.json (documented: yes, on by default), whether the Cursor CLI loads ~/.cursor/hooks.json (unverified), whether Codex trust follows the hook hash and where Codex keeps it, where Codex records project trust (config.toml projects table, trust_level) and how it is looked up, and where Gemini records folder trust (trustedFolders.json, its levels, the settings switch and the environment overrides)"
    checks: [doc]
  - id: "AC-3"
    text: "Every claim that could not be confirmed from the agent's documentation or source is marked **unverified**, at least once per agent section on average, and a closing section names what ari takes from the record: the guarded user command text 'command -v ari >/dev/null 2>&1 || exit 0; ARI_HOOK_SCOPE=user exec ari hook <agent> session-start', the sh -c wrapper for Codex because Codex runs the person's login shell, the yield rule per host, Cursor as a host of the Claude user copy, which agents have a person channel, and the verified user skill locations"
    checks: [doc]
  - id: "AC-4"
    text: "tests/cli/agents-user-scope-doc.test.ts pins AC-1 to AC-3: every agent section has every field and an https source, the hook file variables, the settled questions and the closing section's command; no file under packages/ariadne/src changes, no agent session is started and no hook is run by an agent while checking"
    checks: [doc, drift]
checks:
  doc:
    run: bun test packages/ariadne/tests/cli/agents-user-scope-doc.test.ts --timeout 30000
    expect: pass
    timeout: 120
  drift:
    run: bun test packages/ariadne/tests/cli/command-drift.test.ts --timeout 30000
    expect: pass
    timeout: 300
invariants:
  - bun biome check packages/ariadne
budget:
  attempts: 3
---
The user scope of ari (`ari install --scope user`, decided by the owner: session-start hooks only at user level, plus a receipted Claude Code skill) needs facts about each agent before any code is written: where its user-level hook file lives, how the command string runs, whether layers de-duplicate, whether project hooks need trust, which channel reaches the person at session start, and where user skills and instruction files live.

This task is the spike. It writes `packages/ariadne/docs/agents-user-scope.md` from the official documentation and, where the documentation is silent, from the agents' public source at a named commit, and it pins the page's structure with a documentation test. It starts no agent session and runs no hook through an agent; Cursor and Copilot CLI are not installed on this machine, so their rows rest on documentation only and say so.

A reviewer verifies it by reading the page against the cited URLs and source files and running the two checks.
