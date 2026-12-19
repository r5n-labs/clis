import { describe, expect, test } from "bun:test";
import { UsageError } from "@r5n/cli-core";
import { flagAnswers, type InstallFlags, unattendedAnswers } from "../../src/services/install/answers";
import {
  candidateTargets,
  installWarnings,
  planInstall,
  preselectedTargets,
  routingCandidates,
} from "../../src/services/install/planner";
import type {
  AgentKind,
  ConfiguredAgent,
  InstallAgent,
  InstallAnswers,
  InstallState,
  Problem,
  TargetState,
  TargetStatus,
} from "../../src/services/install/types";
import { exitFrom } from "../helpers/errors";

const ALL_AGENTS: readonly InstallAgent[] = ["claude", "codex", "gemini", "cursor", "copilot"];
const LABELS: Record<InstallAgent, string> = {
  claude: "Claude Code",
  codex: "Codex CLI",
  copilot: "GitHub Copilot CLI",
  cursor: "Cursor",
  gemini: "Gemini CLI",
};
const FILES: Record<InstallAgent, Record<AgentKind, string>> = {
  claude: { hooks: ".claude/settings.json" },
  codex: { hooks: ".codex/hooks.json" },
  copilot: { hooks: ".github/hooks/ari.json" },
  cursor: { hooks: ".cursor/hooks.json" },
  gemini: { hooks: ".gemini/settings.json" },
};
const NO_LEGACY = { mcp: [], skills: [] };
const PRESETS: readonly InstallAgent[] = ["claude", "codex", "gemini"];
const MANAGER_HINT = "pre-commit:\n  commands:\n    ari:\n      run: ari hook git pre-commit";

type StateOptions = {
  onPath?: readonly InstallAgent[];
  status?: Record<string, TargetStatus>;
  problems?: Record<string, Problem>;
  initialised?: boolean;
  hookManager?: boolean;
  hookManagerRunsAri?: boolean;
  configured?: readonly ConfiguredAgent[];
  reviewCommand?: string | null;
  legacy?: InstallState["legacy"];
  instructions?: InstallState["instructions"];
};

function makeState(options: StateOptions = {}): InstallState {
  const onPath = options.onPath ?? ["claude", "codex"];
  const initialised = options.initialised ?? true;
  const target = (id: string, agent: InstallAgent | null, kind: TargetState["kind"], file: string): TargetState => ({
    agent,
    file,
    id,
    kind,
    problem: options.problems?.[id] ?? null,
    scope: "project",
    status: options.status?.[id] ?? "missing",
  });
  const perAgent = ALL_AGENTS.map((agent) => target(`hooks:${agent}`, agent, "hooks", FILES[agent].hooks));
  return {
    agents: ALL_AGENTS.map((agent) => ({
      agent,
      binaries: [agent],
      binary: onPath.includes(agent) ? agent : null,
      kinds: ["hooks"],
      label: LABELS[agent],
      path: onPath.includes(agent) ? `/usr/local/bin/${agent}` : null,
      preset: PRESETS.includes(agent),
      support: agent === "copilot" ? "partial" : "verified",
      version: onPath.includes(agent) ? "1.0.0" : null,
    })),
    configInvalid: false,
    configured: options.configured ?? [],
    gitHooksDirectory: ".git/hooks",
    hookManager:
      options.hookManager === true
        ? {
            hint: MANAGER_HINT,
            lines: MANAGER_HINT.split("\n"),
            name: "lefthook",
            runsAri: options.hookManagerRunsAri ?? false,
          }
        : null,
    initialised,
    instructions: options.instructions ?? [],
    legacy: options.legacy ?? {
      claude: [],
      project: { ...NO_LEGACY, scope: "project" },
      user: { ...NO_LEGACY, scope: "user" },
    },
    pack: null,
    packs: [
      { description: "Implement the contract", name: "basic" },
      { description: "Test first", name: "tdd" },
    ],
    root: "/repo",
    routing: { review: null, reviewCommand: options.reviewCommand ?? null, task: null },
    targets: [
      ...(initialised ? [target("agents-md", null, "config", "AGENTS.md")] : []),
      ...perAgent,
      ...(options.hookManager === true ? [] : [target("git", null, "git", ".git/hooks")]),
    ],
  };
}

function answers(state: InstallState, overrides: Partial<InstallAnswers> = {}): InstallAnswers {
  const agents = overrides.agents ?? ["claude", "codex"];
  const init = overrides.init ?? false;
  return {
    agents,
    init,
    pack: null,
    recommended: true,
    routing: null,
    targets: candidateTargets(state, agents, init),
    ...overrides,
  };
}

function skips(state: InstallState, given: InstallAnswers): Record<string, string | null> {
  return Object.fromEntries(planInstall(state, given).targets.map((target) => [target.id, target.skip]));
}

function codes(state: InstallState, given: InstallAnswers): string[] {
  return installWarnings(state, given).map((warning) => warning.code);
}

describe("install planner: recommended targets", () => {
  test("installs the hooks of every agent, and leaves out a reader of Claude Code's hooks with the reason", () => {
    const state = makeState({ onPath: ["claude", "copilot"] });
    const plan = skips(state, answers(state, { agents: ["claude", "copilot"] }));

    expect(Object.keys(plan)).toEqual(["agents-md", "hooks:claude", "hooks:copilot", "git"]);
    expect(plan["hooks:copilot"]).toBe("GitHub Copilot CLI runs Claude Code's hooks from .claude/settings.json");
    expect(plan["hooks:claude"]).toBeNull();
    expect(plan.git).toBeNull();
  });

  test("leaves out the copies another agent already covers, with the reason, and drops their warnings", () => {
    const state = makeState({ onPath: ALL_AGENTS });
    const given = answers(state, { agents: ALL_AGENTS });
    const plan = skips(state, given);

    expect(plan["hooks:cursor"]).toBe("Cursor runs Claude Code's hooks from .claude/settings.json");
    const warnings = planInstall(state, given).warnings;
    expect(warnings.filter((warning) => warning.code === "hooks-twice")).toEqual([]);
    expect(warnings.map((warning) => warning.code)).not.toContain("skill-twice");
  });

  test("orders configuration first and routing last", () => {
    const state = makeState({ initialised: false });
    const plan = planInstall(
      state,
      answers(state, {
        init: true,
        pack: "tdd",
        routing: { review: { agent: "codex", model: "gpt-5.5" }, task: { agent: "claude", model: null } },
      }),
    );
    const ids = plan.targets.map((target) => target.id);

    expect(ids.slice(0, 2)).toEqual(["config", "agents-md"]);
    expect(ids.at(-1)).toBe("routing");
    expect(ids.filter((id) => id === "agents-md")).toHaveLength(1);
    expect(plan.pack).toBe("tdd");
  });

  test("pre-selects only what is missing or outdated, and Claude Code's hooks while the settings key is missing", () => {
    const current = makeState({ status: { "hooks:claude": "current", "hooks:codex": "outdated" } });

    expect(preselectedTargets(current, ["claude", "codex"], false)).toEqual(["agents-md", "hooks:codex", "git"]);

    const pending = makeState({ status: { "hooks:claude": "current" } });
    const claude = pending.targets.find((target) => target.id === "hooks:claude");
    if (claude !== undefined) Object.assign(claude, { settingsPending: true });
    expect(preselectedTargets(pending, ["claude"], false)).toEqual(["agents-md", "hooks:claude", "git"]);
  });

  test("an unknown pack is a usage error", () => {
    const state = makeState({ initialised: false });

    expect(() => planInstall(state, answers(state, { init: true, pack: "nope" }))).toThrow(UsageError);
  });
});

describe("install planner: warnings", () => {
  test("names agents that are not on PATH and keeps their targets", () => {
    const state = makeState({ onPath: ["claude"] });
    const warnings = installWarnings(state, answers(state));

    expect(warnings[0]).toEqual({
      code: "agent-not-found",
      drop: [],
      fix: "ari writes its files anyway; they take effect once Codex CLI is installed",
      message: "Codex CLI was not found on PATH (looked for codex)",
    });
    expect(skips(state, answers(state))["hooks:codex"]).toBeNull();
  });

  test("what ari 0.7 left is one warning whose fix lists the uninstall commands and Claude Code's own", () => {
    const state = makeState({
      legacy: {
        claude: [
          { file: "~/.claude.json", fix: "claude mcp remove --scope user ari", project: null },
          { file: "~/.claude.json", fix: "run 'claude mcp remove --scope local ari' in /repo", project: "/repo" },
        ],
        project: { mcp: [".mcp.json"], scope: "project", skills: [] },
        user: { mcp: [], scope: "user", skills: ["~/.claude/skills/ariadne/SKILL.md"] },
      },
    });
    const warning = installWarnings(state, answers(state)).find((item) => item.code === "legacy-integrations");

    expect(warning?.message).toContain(".mcp.json, ~/.claude/skills/ariadne/SKILL.md");
    expect(warning?.fix).toBe(
      "Run: ari uninstall --mcp --yes; ari uninstall --skills --scope user --yes; claude mcp remove --scope user ari; run 'claude mcp remove --scope local ari' in /repo",
    );
    expect(codes(makeState(), answers(makeState()))).not.toContain("legacy-integrations");
  });

  test("a CLAUDE.md that hides AGENTS.md is a warning when Claude Code is chosen and the block is there", () => {
    const hidden = [{ file: "CLAUDE.md", line: "@AGENTS.md" }];
    const state = makeState({ instructions: hidden, status: { "agents-md": "current" } });

    expect(installWarnings(state, answers(state)).find((item) => item.code === "agents-md-skipped")).toEqual({
      code: "agents-md-skipped",
      drop: [],
      fix: "Add the line @AGENTS.md to CLAUDE.md",
      message: expect.stringContaining("CLAUDE.md"),
    });
    expect(codes(state, answers(state, { agents: ["codex"] }))).not.toContain("agents-md-skipped");
    const fresh = makeState({ initialised: false, instructions: hidden });
    expect(codes(fresh, answers(fresh))).not.toContain("agents-md-skipped");
    expect(codes(fresh, answers(fresh, { init: true }))).toContain("agents-md-skipped");
  });

  test("a git hook manager skips the git hooks and shows the lines to add", () => {
    const state = makeState({ hookManager: true });
    const given = answers(state, { recommended: false, targets: ["git"] });
    const warning = installWarnings(state, given).find((item) => item.code === "git-hooks-managed");

    expect(warning?.message).toBe("lefthook manages this repository's git hooks, so ari leaves them alone");
    expect(warning?.fix).toBe(MANAGER_HINT);
    expect(skips(state, given).git).toBe("lefthook manages this repository's git hooks, so ari leaves them alone");
  });

  test("a git hook manager that already runs ari's checks gets no lines to add", () => {
    const state = makeState({ hookManager: true, hookManagerRunsAri: true });
    const given = answers(state, { recommended: false, targets: ["git"] });

    expect(codes(state, given)).not.toContain("git-hooks-managed");
    expect(skips(state, given).git).toBe("lefthook manages this repository's git hooks, so ari leaves them alone");
  });

  test("Cursor and Copilot hooks next to Claude Code's run twice; the fix leaves out the reader", () => {
    const state = makeState({ onPath: ["claude", "cursor", "copilot"] });
    const given = answers(state, {
      agents: ["claude", "cursor", "copilot"],
      recommended: false,
      targets: ["hooks:claude", "hooks:cursor", "hooks:copilot"],
    });
    const twice = installWarnings(state, given).filter((item) => item.code === "hooks-twice");

    expect(twice.map((item) => item.drop)).toEqual([["hooks:cursor"], ["hooks:copilot"]]);
    expect(twice[0]?.fix).toBe("Leave out Cursor's hooks; it runs Claude Code's");
    expect(skips(state, given)["hooks:cursor"]).toBeNull();
  });

  test("hooks already installed for Cursor point at the uninstall command", () => {
    const state = makeState({ onPath: ["claude", "cursor"], status: { "hooks:cursor": "current" } });
    const given = answers(state, { agents: ["claude", "cursor"], recommended: false, targets: ["hooks:claude"] });
    const twice = installWarnings(state, given).filter((item) => item.code === "hooks-twice");

    expect(twice).toHaveLength(1);
    expect(twice[0]?.drop).toEqual([]);
    expect(twice[0]?.fix).toBe("Run 'ari uninstall --agent cursor --hooks', or leave out Claude Code's hooks");
  });

  test("a target whose file ari cannot edit is warned about, and skipped when recommended", () => {
    const problem = { hint: "Fix .codex/hooks.json by hand", message: ".codex/hooks.json is not valid JSON" };
    const state = makeState({ problems: { "hooks:codex": problem } });
    const explicit = answers(state, { recommended: false, targets: ["hooks:codex"] });

    expect(installWarnings(state, explicit).find((item) => item.code === "target-blocked")).toEqual({
      code: "target-blocked",
      drop: [],
      fix: problem.hint,
      message: problem.message,
    });
    expect(skips(state, explicit)["hooks:codex"]).toBeNull();
    expect(skips(state, answers(state))["hooks:codex"]).toBe(`${problem.message}. ${problem.hint}`);
  });
});

describe("install planner: routing", () => {
  const choice = { review: { agent: "codex", model: "gpt-5.5" }, task: { agent: "claude", model: null } };

  test("needs the configuration, now or in the same run", () => {
    const state = makeState({ initialised: false });

    expect(() => planInstall(state, answers(state, { routing: choice }))).toThrow(UsageError);
    expect(() => planInstall(state, answers(state, { init: true, routing: choice }))).not.toThrow();
  });

  test("accepts configured agents and presets, and rejects other names", () => {
    const state = makeState({ configured: [{ model: null, name: "judge", roles: ["review"] }] });
    const custom = { ...choice, review: { agent: "judge", model: null } };

    expect(() => planInstall(state, answers(state, { routing: custom }))).not.toThrow();
    expect(() =>
      planInstall(state, answers(state, { routing: { ...choice, task: { agent: "cursor", model: null } } })),
    ).toThrow(UsageError);
  });

  test("refuses to set review.agent while review.command runs the review gate", () => {
    const state = makeState({ reviewCommand: "make review" });

    const error = exitFrom(() => planInstall(state, answers(state, { routing: choice })));

    expect(error._tag).toBe("ReviewCommandSet");
    expect(error.hint).toBe("Remove review.command from .ari/config.json, or leave the review agent out");
  });

  test("candidates are the configured agents, then the presets among the chosen agents", () => {
    const state = makeState({ configured: [{ model: "opus", name: "judge", roles: ["review"] }] });

    expect(routingCandidates(state, ["claude", "cursor", "codex"])).toEqual([
      { configured: true, model: "opus", name: "judge", roles: ["review"] },
      { configured: false, model: null, name: "claude", roles: [] },
      { configured: false, model: null, name: "codex", roles: [] },
    ]);
  });
});

describe("install flags", () => {
  function unattended(state: InstallState, flags: InstallFlags, yes: boolean): InstallAnswers {
    return unattendedAnswers(state, flagAnswers(flags), yes);
  }

  test("without a terminal and with no layer flag, plans only the configuration and the AGENTS.md block", () => {
    expect(unattended(makeState({ initialised: false }), {}, false)).toEqual({
      agents: [],
      init: true,
      pack: null,
      recommended: false,
      routing: null,
      targets: [],
    });
    expect(unattended(makeState(), { pack: "tdd" }, false)).toMatchObject({ init: true, pack: "tdd", targets: [] });
  });

  test("without a terminal, a partial layer names every missing flag in one usage error", () => {
    const error = exitFrom(() =>
      unattended(makeState({ initialised: false }), { taskAgent: "claude", reviewAgent: "codex" }, false),
    );

    expect(error).toBeInstanceOf(UsageError);
    expect(error.message).toBe("ari install needs --agent and --hooks or --git-hooks when it cannot ask");
    expect(error.hint).toContain("ari install --agent claude,codex --hooks");
  });

  test("--yes chooses the agents found on PATH or already set up, and every supported target", () => {
    const state = makeState({ onPath: ["codex"], status: { "hooks:gemini": "current" } });
    const given = unattended(state, {}, true);

    expect(given.agents).toEqual(["codex", "gemini"]);
    expect(given.recommended).toBe(true);
    expect(given.targets).toContain("hooks:gemini");
  });

  test("--yes with no agent found asks for --agent", () => {
    const error = exitFrom(() => unattended(makeState({ onPath: [] }), {}, true));

    expect(error.message).toBe("ari install needs --agent when it cannot ask; no agent was found on PATH");
  });

  test("kind flags install exactly those kinds; --git-hooks alone needs no agent", () => {
    const state = makeState();

    expect(unattended(state, { agent: "claude,codex", hooks: true }, false)).toMatchObject({
      recommended: false,
      targets: ["hooks:claude", "hooks:codex"],
    });
    expect(unattended(state, { gitHooks: true }, false)).toMatchObject({ agents: [], targets: ["git"] });
  });

  test("a missing configuration or --pack makes install write the configuration and the block", () => {
    expect(
      unattended(makeState({ initialised: false }), { agent: "claude", hooks: true, pack: "tdd" }, false),
    ).toMatchObject({ init: true, pack: "tdd" });
  });

  test.each([
    [{ agent: "claude,vim" }, 'ari install has no agent "vim"'],
    [{ agent: " , " }, "--agent needs at least one agent"],
    [{ taskModel: "opus" }, "--task-model needs --task-agent and --review-agent"],
    [{ taskAgent: "claude" }, "Routing needs --review-agent as well"],
    [{ pack: " " }, "--pack must not be empty"],
  ] as const)("rejects %p", (flags, message) => {
    const error = exitFrom(() => flagAnswers(flags));

    expect(error).toBeInstanceOf(UsageError);
    expect(error.message).toContain(message);
  });
});

describe("install planner: untracked hooks files and run.setup", () => {
  function markUntracked(state: InstallState, ...ids: string[]): void {
    for (const target of state.targets) if (ids.includes(target.id)) Object.assign(target, { untracked: true });
  }

  function untrackedFiles(state: InstallState, given: InstallAnswers): string[] {
    return installWarnings(state, given)
      .filter((warning) => warning.code === "hooks-untracked")
      .map((warning) => warning.message.split(" ")[0] ?? "");
  }

  test("warns for each untracked hooks file that the install plans, with the file to commit or its directory to ignore", () => {
    const state = makeState({ status: { "hooks:codex": "current" } });
    markUntracked(state, "hooks:claude", "hooks:codex", "hooks:copilot");

    expect(installWarnings(state, answers(state)).find((warning) => warning.code === "hooks-untracked")).toEqual({
      code: "hooks-untracked",
      drop: [],
      fix: "Commit .claude/settings.json, or add .claude/ to .gitignore",
      message:
        ".claude/settings.json is untracked and not ignored by git, so formatters and linters that walk the repository will read it",
    });
    expect(untrackedFiles(state, answers(state))).toEqual([".claude/settings.json", ".codex/hooks.json"]);
    expect(untrackedFiles(state, answers(state, { agents: ["claude"] }))).toEqual([".claude/settings.json"]);
    expect(untrackedFiles(state, answers(state, { recommended: false, targets: ["git"] }))).toEqual([]);
    expect(
      untrackedFiles(state, answers(state, { agents: ["copilot"], recommended: false, targets: ["hooks:copilot"] })),
    ).toEqual([".github/hooks/ari.json"]);
  });

  test("--run-setup parses one command, plans the configuration row and warns while it changes run.setup", () => {
    const state = makeState();
    const given = unattendedAnswers(state, flagAnswers({ runSetup: "bun install --frozen-lockfile" }), false);

    expect(given).toMatchObject({ init: true, runSetup: ["bun", "install", "--frozen-lockfile"], targets: [] });
    const plan = planInstall(state, answers(state, { init: false, runSetup: ["bun", "install"], targets: [] }));
    expect(plan.runSetup).toEqual(["bun", "install"]);
    expect(plan.targets.map((target) => target.id)).toEqual(["config"]);
    expect(plan.warnings.find((warning) => warning.code === "run-setup-untrusted")).toEqual({
      code: "run-setup-untrusted",
      drop: [],
      fix: "A person reviews it with 'ari approve --config' and trusts it with 'ari approve --config --yes'",
      message:
        'run.setup will start ["bun","install"] in every new run worktree, and ari runs it only once a person trusts it',
    });

    const kept = { ...state, runSetup: [["bun", "install"]] };
    expect(codes(kept, answers(kept, { runSetup: ["bun", "install"] }))).not.toContain("run-setup-untrusted");
    expect(codes(state, answers(state))).not.toContain("run-setup-untrusted");
  });

  test("an empty --run-setup or one that needs a shell is a usage error before anything is planned", () => {
    for (const [runSetup, message] of [
      ["  ", "--run-setup needs a command"],
      ["bun install && bun test", "--run-setup holds '&&', which needs a shell"],
    ] as const) {
      const error = exitFrom(() => flagAnswers({ runSetup }));
      expect(error).toBeInstanceOf(UsageError);
      expect(error.message).toBe(message);
    }
  });
});
