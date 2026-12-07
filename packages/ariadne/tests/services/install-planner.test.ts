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
import type { InstallScope } from "../../src/services/integrations/scope";
import { exitFrom } from "../helpers/errors";

const ALL_AGENTS: readonly InstallAgent[] = ["claude", "codex", "gemini", "cursor", "copilot"];
const LABELS: Record<InstallAgent, string> = {
  claude: "Claude Code",
  codex: "Codex CLI",
  copilot: "GitHub Copilot CLI",
  cursor: "Cursor",
  gemini: "Gemini CLI",
};
const FILES: Record<InstallAgent, Partial<Record<AgentKind, string>>> = {
  claude: { hooks: ".claude/settings.json", mcp: ".mcp.json", skill: ".claude/skills" },
  codex: { hooks: ".codex/hooks.json", mcp: ".codex/config.toml", skill: ".agents/skills" },
  copilot: { hooks: ".github/hooks/ari.json" },
  cursor: { hooks: ".cursor/hooks.json", mcp: ".cursor/mcp.json", skill: ".cursor/skills" },
  gemini: { hooks: ".gemini/settings.json", mcp: ".gemini/settings.json", skill: ".gemini/skills" },
};
const USER_SCOPE: Record<InstallAgent, readonly AgentKind[]> = {
  claude: ["skill"],
  codex: ["mcp", "skill"],
  copilot: [],
  cursor: ["mcp", "skill"],
  gemini: ["mcp", "skill"],
};
const PRESETS: readonly InstallAgent[] = ["claude", "codex", "gemini"];
const MANAGER_HINT = "pre-commit:\n  commands:\n    ari:\n      run: ari hook git pre-commit";

type StateOptions = {
  onPath?: readonly InstallAgent[];
  status?: Record<string, TargetStatus>;
  problems?: Record<string, Problem>;
  initialised?: boolean;
  hookManager?: boolean;
  configured?: readonly ConfiguredAgent[];
  reviewCommand?: string | null;
};

function makeState(options: StateOptions = {}): InstallState {
  const onPath = options.onPath ?? ["claude", "codex"];
  const initialised = options.initialised ?? true;
  const target = (
    id: string,
    agent: InstallAgent | null,
    kind: TargetState["kind"],
    scope: InstallScope,
    file: string,
  ): TargetState => {
    const key = scope === "user" ? `${id}@user` : id;
    return {
      agent,
      file: scope === "user" ? `~/${file}` : file,
      id,
      kind,
      problem: options.problems?.[key] ?? null,
      scope,
      status: options.status?.[key] ?? "missing",
    };
  };
  const perAgent = ALL_AGENTS.flatMap((agent) =>
    (["hooks", "mcp", "skill"] as const).flatMap((kind) => {
      const file = FILES[agent][kind];
      if (file === undefined) return [];
      const id = `${kind}:${agent}`;
      const user = kind !== "hooks" && USER_SCOPE[agent].includes(kind) ? [target(id, agent, kind, "user", file)] : [];
      return [target(id, agent, kind, "project", file), ...user];
    }),
  );
  return {
    agents: ALL_AGENTS.map((agent) => ({
      agent,
      binaries: [agent],
      kinds: (["hooks", "mcp", "skill"] as const).filter((kind) => FILES[agent][kind] !== undefined),
      label: LABELS[agent],
      path: onPath.includes(agent) ? `/usr/local/bin/${agent}` : null,
      preset: PRESETS.includes(agent),
      support: agent === "copilot" ? "partial" : "verified",
      userScope: USER_SCOPE[agent],
      version: onPath.includes(agent) ? "1.0.0" : null,
    })),
    configured: options.configured ?? [],
    gitHooksDirectory: ".git/hooks",
    hookManager:
      options.hookManager === true ? { hint: MANAGER_HINT, lines: MANAGER_HINT.split("\n"), name: "lefthook" } : null,
    initialised,
    pack: null,
    packs: [
      { description: "Implement the contract", name: "basic" },
      { description: "Test first", name: "tdd" },
    ],
    root: "/repo",
    routing: { review: null, reviewCommand: options.reviewCommand ?? null, task: null },
    targets: [
      ...(initialised ? [target("agents-md", null, "config", "project", "AGENTS.md")] : []),
      ...perAgent,
      ...(options.hookManager === true ? [] : [target("git", null, "git", "project", ".git/hooks")]),
    ],
  };
}

function answers(state: InstallState, overrides: Partial<InstallAnswers> = {}): InstallAnswers {
  const agents = overrides.agents ?? ["claude", "codex"];
  const scope = overrides.scope ?? "project";
  const init = overrides.init ?? false;
  return {
    agents,
    init,
    pack: null,
    recommended: true,
    routing: null,
    scope,
    targets: candidateTargets(state, agents, scope, init),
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
  test("installs every supported target and skips copilot's missing integrations with a reason", () => {
    const state = makeState({ onPath: ["claude", "copilot"] });
    const plan = skips(state, answers(state, { agents: ["claude", "copilot"] }));

    expect(plan["mcp:copilot"]).toBe("ari has no MCP server integration for GitHub Copilot CLI");
    expect(plan["skill:copilot"]).toBe("ari has no skill integration for GitHub Copilot CLI");
    expect(plan["hooks:copilot"]).toBe("GitHub Copilot CLI runs Claude Code's hooks from .claude/settings.json");
    expect(plan["hooks:claude"]).toBeNull();
    expect(plan["mcp:claude"]).toBeNull();
    expect(plan.git).toBeNull();
  });

  test("leaves out the copies another agent already covers, with the reason, and drops their warnings", () => {
    const state = makeState({ onPath: ALL_AGENTS });
    const given = answers(state, { agents: ALL_AGENTS });
    const plan = skips(state, given);

    expect(plan["hooks:cursor"]).toBe("Cursor runs Claude Code's hooks from .claude/settings.json");
    expect(plan["skill:gemini"]).toBe("Gemini CLI also reads .agents/skills, where Codex CLI's copy is");
    expect(plan["skill:cursor"]).toBe("Cursor also reads .claude/skills, where Claude Code's copy is");
    const warnings = planInstall(state, given).warnings;
    expect(warnings.filter((warning) => warning.code === "hooks-twice")).toEqual([]);
    expect(warnings.filter((warning) => warning.code === "skill-twice")).toEqual([
      {
        code: "skill-twice",
        drop: [],
        fix: "The copies match apart from ariadne-setup, which only .claude/skills holds; keep both while Claude Code and Codex CLI need them",
        message:
          "Cursor reads .claude/skills and .agents/skills, so it would load the ariadne skills twice, apart from ariadne-setup, which only .claude/skills holds",
      },
    ]);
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

  test("pre-selects only what is missing or outdated and not installed in the other scope", () => {
    const state = makeState({
      status: { "hooks:claude": "current", "mcp:codex": "outdated", "skill:codex@user": "current" },
    });

    expect(preselectedTargets(state, ["claude", "codex"], "project", false)).toEqual([
      "agents-md",
      "hooks:codex",
      "mcp:claude",
      "mcp:codex",
      "skill:claude",
      "git",
    ]);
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

  test("Claude Code user-scope MCP is skipped with the command that does it", () => {
    const state = makeState();
    const given = answers(state, { recommended: false, scope: "user", targets: ["mcp:claude", "mcp:codex"] });
    const warning = installWarnings(state, given).find((item) => item.code === "claude-user-mcp");

    expect(warning?.fix).toBe("Run: claude mcp add --scope user ari -- ari mcp serve");
    expect(skips(state, given)["mcp:claude"]).toContain("claude mcp add --scope user ari -- ari mcp serve");
    expect(skips(state, given)["mcp:codex"]).toBeNull();
  });

  test("a git hook manager skips the git hooks and shows the lines to add", () => {
    const state = makeState({ hookManager: true });
    const given = answers(state, { recommended: false, targets: ["git"] });
    const warning = installWarnings(state, given).find((item) => item.code === "git-hooks-managed");

    expect(warning?.message).toBe("lefthook manages this repository's git hooks, so ari leaves them alone");
    expect(warning?.fix).toBe(MANAGER_HINT);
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
    expect(twice[0]?.fix).toBe("Run 'ari hooks uninstall --agent cursor', or leave out Claude Code's hooks");
  });

  test("a Gemini skill beside Codex's is loaded twice; the fix leaves out Gemini's copy", () => {
    const state = makeState({ onPath: ["codex", "gemini"] });
    const given = answers(state, {
      agents: ["codex", "gemini"],
      recommended: false,
      targets: ["skill:codex", "skill:gemini"],
    });
    const twice = installWarnings(state, given).filter((item) => item.code === "skill-twice");

    expect(twice).toEqual([
      {
        code: "skill-twice",
        drop: ["skill:gemini"],
        fix: "Leave out Gemini CLI's own skill; it reads the copy in .agents/skills",
        message: "Gemini CLI reads .gemini/skills and .agents/skills, so it would load the ariadne skills twice",
      },
    ]);
  });

  test("a Cursor skill beside Claude's is loaded twice, except the setup skill that only Claude's copy holds", () => {
    const state = makeState({ onPath: ["claude", "cursor"] });
    const given = answers(state, {
      agents: ["claude", "cursor"],
      recommended: false,
      targets: ["skill:claude", "skill:cursor"],
    });
    const twice = installWarnings(state, given).filter((item) => item.code === "skill-twice");

    expect(twice).toEqual([
      {
        code: "skill-twice",
        drop: ["skill:cursor"],
        fix: "Leave out Cursor's own skill; it reads the copy in .claude/skills",
        message:
          "Cursor reads .cursor/skills and .claude/skills, so it would load the ariadne skills twice, apart from ariadne-setup, which only .claude/skills holds",
      },
    ]);
  });

  test("a skill only for Cursor raises no duplicate warning", () => {
    const state = makeState({ onPath: ["cursor"] });
    const given = answers(state, { agents: ["cursor"], recommended: false, targets: ["skill:cursor"] });

    expect(codes(state, given)).not.toContain("skill-twice");
  });

  test("a target whose file ari cannot edit is warned about, and skipped when recommended", () => {
    const problem = {
      hint: "Rename the existing 'ari' server",
      message: ".mcp.json has an 'ari' server ari did not add",
    };
    const state = makeState({ problems: { "mcp:claude": problem } });
    const explicit = answers(state, { recommended: false, targets: ["mcp:claude"] });

    expect(installWarnings(state, explicit).find((item) => item.code === "target-blocked")).toEqual({
      code: "target-blocked",
      drop: [],
      fix: problem.hint,
      message: problem.message,
    });
    expect(skips(state, explicit)["mcp:claude"]).toBeNull();
    expect(skips(state, answers(state))["mcp:claude"]).toBe(`${problem.message}. ${problem.hint}`);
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

  test("without a terminal, names every missing flag in one usage error", () => {
    const error = exitFrom(() => unattended(makeState({ initialised: false }), {}, false));

    expect(error).toBeInstanceOf(UsageError);
    expect(error.message).toBe(
      "ari install needs --init and --agent and --hooks, --mcp, --skills or --git-hooks when it cannot ask",
    );
    expect(error.hint).toContain("ari install --init --agent claude,codex --yes");
  });

  test("--yes chooses the agents found on PATH or already set up, and every supported target", () => {
    const state = makeState({ onPath: ["codex"], status: { "hooks:gemini": "current" } });
    const given = unattended(state, {}, true);

    expect(given.agents).toEqual(["codex", "gemini"]);
    expect(given.recommended).toBe(true);
    expect(given.scope).toBe("project");
    expect(given.targets).toContain("skill:gemini");
  });

  test("--yes with no agent found asks for --agent", () => {
    const error = exitFrom(() => unattended(makeState({ onPath: [] }), {}, true));

    expect(error.message).toBe("ari install needs --agent when it cannot ask; no agent was found on PATH");
  });

  test("kind flags install exactly those kinds; --git-hooks alone needs no agent", () => {
    const state = makeState();

    expect(unattended(state, { agent: "claude,codex", mcp: true }, false)).toMatchObject({
      recommended: false,
      targets: ["mcp:claude", "mcp:codex"],
    });
    expect(unattended(state, { gitHooks: true }, false)).toMatchObject({ agents: [], targets: ["git"] });
  });

  test("--pack implies --init", () => {
    expect(
      unattended(makeState({ initialised: false }), { agent: "claude", hooks: true, pack: "tdd" }, false),
    ).toMatchObject({ init: true, pack: "tdd" });
  });

  test.each([
    [{ agent: "claude,vim" }, 'ari install has no agent "vim"'],
    [{ agent: " , " }, "--agent needs at least one agent"],
    [{ taskModel: "opus" }, "--task-model needs --task-agent and --review-agent"],
    [{ taskAgent: "claude" }, "Routing needs --review-agent as well"],
    [{ scope: "global" }, "global"],
    [{ pack: " " }, "--pack must not be empty"],
  ] as const)("rejects %p", (flags, message) => {
    const error = exitFrom(() => flagAnswers(flags));

    expect(error).toBeInstanceOf(UsageError);
    expect(error.message).toContain(message);
  });
});
