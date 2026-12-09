import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { executePlan } from "../../src/services/install/apply";
import { planInstall } from "../../src/services/install/planner";
import { detectInstallState } from "../../src/services/install/state";
import type { InstallAnswers, InstallPlan } from "../../src/services/install/types";
import { seededRepo, type TestRepo } from "../helpers/git-repo";

const READ_ONLY = 0o555;
const WRITABLE = 0o755;

let repo: TestRepo;
let savedHome: string | undefined;

beforeEach(async () => {
  repo = await seededRepo({ "README.md": "# fixture\n" }, { initialise: false });
  savedHome = process.env.HOME;
  process.env.HOME = join(repo.parent, "home");
});

afterEach(() => {
  if (existsSync(join(repo.root, ".codex"))) chmodSync(join(repo.root, ".codex"), WRITABLE);
  if (savedHome === undefined) delete process.env.HOME;
  else process.env.HOME = savedHome;
  repo.dispose();
});

async function plan(overrides: Partial<InstallAnswers>): Promise<InstallPlan> {
  const state = await detectInstallState(repo.root);
  return planInstall(state, {
    agents: ["claude", "codex"],
    init: false,
    pack: null,
    recommended: false,
    routing: null,
    targets: [],
    ...overrides,
  });
}

function actions(rows: readonly { kind: string; agent: string | null; file: string | null; action: string }[]) {
  return rows.map((row) => `${row.kind}:${row.agent ?? "-"} ${row.file ?? "-"} ${row.action}`);
}

describe("executePlan", () => {
  test("a preview reports the hooks and the auto memory key of Claude Code, and writes nothing", async () => {
    const planned = await plan({ agents: ["claude", "gemini"], init: true, targets: ["hooks:claude", "hooks:gemini"] });
    const preview = await executePlan(repo.root, planned, "preview");

    expect(preview.failed).toBe(false);
    expect(actions(preview.rows)).toEqual([
      "config:- .ari/config.json created",
      "config:- AGENTS.md created",
      "hooks:claude .claude/settings.json created",
      "memory:claude .claude/settings.json created",
      "hooks:gemini .gemini/settings.json created",
    ]);
    expect(preview.rows.find((row) => row.kind === "memory")).toMatchObject({ key: "autoMemoryEnabled", undo: null });
    expect(await repo.git("status", "--porcelain", "--untracked-files=all")).toBe("");
  });

  test("applying reports what the preview predicted, and a second preview finds nothing to do", async () => {
    const planned = await plan({ agents: ["claude", "gemini"], init: true, targets: ["hooks:claude", "hooks:gemini"] });
    const preview = await executePlan(repo.root, planned, "preview");
    const applied = await executePlan(repo.root, planned, "apply");

    expect(actions(applied.rows)).toEqual(actions(preview.rows));
    const again = await executePlan(
      repo.root,
      await plan({ agents: ["claude", "gemini"], targets: ["hooks:claude", "hooks:gemini"] }),
      "preview",
    );
    expect(again.rows.map((row) => row.action)).toEqual(["unchanged", "unchanged", "unchanged"]);
  });

  test("stops at the first failure, keeps what is done and marks the rest pending", async () => {
    mkdirSync(join(repo.root, ".codex"));
    chmodSync(join(repo.root, ".codex"), READ_ONLY);
    const planned = await plan({
      agents: ["claude", "codex", "gemini"],
      targets: ["hooks:claude", "hooks:codex", "hooks:gemini"],
    });
    const events: string[] = [];
    const applied = await executePlan(repo.root, planned, "apply", {
      done: (target) => events.push(`done ${target.id}`),
      failed: (target) => events.push(`failed ${target.id}`),
      start: (target) => events.push(`start ${target.id}`),
    });

    expect(applied.failed).toBe(true);
    expect(actions(applied.rows)).toEqual([
      "hooks:claude .claude/settings.json created",
      "memory:claude .claude/settings.json created",
      "hooks:codex .codex/hooks.json failed",
      "hooks:gemini .gemini/settings.json pending",
    ]);
    const failure = applied.rows[2];
    expect(failure?.reason).toContain(".codex");
    expect(failure?.hint).toBe("Fix the cause, then run 'ari install' again; it keeps what is already done");
    expect(events).toEqual(["start hooks:claude", "done hooks:claude", "start hooks:codex", "failed hooks:codex"]);
    expect(existsSync(join(repo.root, ".claude/settings.json"))).toBe(true);
    expect(existsSync(join(repo.root, ".gemini/settings.json"))).toBe(false);
  });
});
