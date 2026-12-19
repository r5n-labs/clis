import { beforeEach, describe, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import type { GateResult } from "../../src/domain/types";
import { evaluateHook } from "../../src/services/hooks/policy";
import { hookAdapter } from "../../src/services/hooks/registry";
import { ariJson, expectOk, startedTask } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import type { ContractFields } from "../helpers/tasks";

type Checked = { gates: GateResult[] };

const CLAUDE = hookAdapter("claude");
const DRAWN_PACK = [
  "name: drawn",
  "description: A drawing, then the work",
  "stages:",
  "  - name: build",
  "    instruction: Draw and build {id}.",
  '    gates: [{ kind: artifact, path: ".ari/designs/{id}/drawing.svg", minBytes: 1 }, { kind: scope }]',
  "",
].join("\n");

const repo = perTestRepo(() => seededRepo({ "src/app.ts": "a\n", "docs/guide.md": "guide\n" }, { initialise: false }));

beforeEach(async () => {
  await expectOk(repo, ["install"]);
});

function feature(overrides: Partial<ContractFields> = {}): ContractFields {
  return {
    checks: { app: { run: "test -f src/app.ts" } },
    criteria: [{ checks: ["app"], id: "AC-1", text: "The app exists" }],
    scope: ["src/**"],
    title: "Add the feature",
    ...overrides,
  };
}

async function edit(path: string): Promise<string> {
  const input = {
    command: null,
    cwd: repo.root,
    event: "before-edit" as const,
    paths: [join(repo.root, path)],
    tool: null,
  };
  return (await evaluateHook(input, CLAUDE)).decision.kind;
}

async function shell(command: string): Promise<string> {
  const input = { command, cwd: repo.root, event: "before-shell" as const, paths: [], tool: null };
  return (await evaluateHook(input, CLAUDE)).decision.kind;
}

describe("the before-edit hook judges paths under .ari as the scope gate does", () => {
  test("it denies exactly the paths that the scope gate then fails", async () => {
    const id = await startedTask(repo, feature());
    const paths = [
      `.ari/designs/${id}.md`,
      ".ari/designs/other-task.md",
      `.ari/designs/${id}/notes.md`,
      ".ari/designs/CLAUDE.md",
      ".ari/designs/notes.txt",
      ".ari/tasks/claude.md",
      "src/feature.ts",
      "docs/x.md",
    ];
    const denied: string[] = [];
    for (const path of paths) if ((await edit(path)) === "deny") denied.push(path);

    for (const path of paths) repo.write(path, "Some notes.\n");
    const checked = await ariJson<Checked>(repo, ["check"]);
    const scope = checked.gates.find(({ gate }) => gate === "scope");

    expect(denied.sort()).toEqual(
      [
        ".ari/designs/CLAUDE.md",
        `.ari/designs/${id}/notes.md`,
        ".ari/designs/notes.txt",
        ".ari/tasks/claude.md",
        "docs/x.md",
      ].sort(),
    );
    expect(scope?.ok).toBe(false);
    expect(scope?.details).toEqual(denied);
  });

  test("it allows a nested design that the task's scope lists", async () => {
    const id = await startedTask(repo, feature({ scope: ["src/**", ".ari/designs/**"] }));

    expect(await edit(`.ari/designs/${id}/notes.md`)).toBe("allow");
    expect(await edit(".ari/designs/CLAUDE.md")).toBe("allow");
    expect(await edit(".ari/tasks/claude.md")).toBe("deny");
  });

  test("it allows the artifacts that the task's pack declares, and the shell hook their directories", async () => {
    repo.write(".ari/packs/drawn.yaml", DRAWN_PACK);
    await repo.commitAll("the drawn pack");
    const id = await startedTask(repo, feature({ pack: "drawn" }));
    rmSync(join(repo.root, ".ari/designs"), { force: true, recursive: true });

    expect(await edit(`.ari/designs/${id}/drawing.svg`)).toBe("allow");
    expect(await edit(`.ari/designs/${id}/notes.md`)).toBe("deny");
    expect(await shell(`mkdir -p .ari/designs/${id}`)).toBe("allow");
    expect(await shell("mkdir -p .ari/designs")).toBe("allow");
    expect(await shell("mkdir -p .ari/designs/elsewhere")).toBe("deny");
    expect(await shell("touch .ari/designs/notes.txt")).toBe("deny");
  });
});
