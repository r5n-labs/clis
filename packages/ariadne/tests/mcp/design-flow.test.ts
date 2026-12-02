import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { cpSync, rmSync } from "node:fs";
import { join } from "node:path";
import { ari, expectOk } from "../helpers/cli";
import { createRepo, type TestRepo } from "../helpers/git-repo";
import { contractText } from "../helpers/tasks";
import { callTool } from "./helpers";

type Reported = { data: unknown; isError: boolean };
type Gate = { gate: string; ok: boolean; details: string[] };
type Checked = { ok: boolean; stage: string; gates: Gate[] };
type Saved = { id: string; saved: boolean; artifacts: string[] };
type Done = { outcome: string; stage: string; snapshot?: string; next: { stage: string } | null };
type Created = {
  id: string;
  contractPath: string;
  pack: string;
  status: string;
  title: string;
  designs: { path: string; created: boolean }[];
};
type Noted = { target: string; entry: { id: string; kind: string } };

const TITLE = "Add the thing";
const ID = "add-the-thing";
const DESIGN = `.ari/designs/${ID}.md`;
const SECTIONS = [
  "Problem",
  "Context",
  "Options",
  "Decision",
  "Acceptance criteria",
  "Scope",
  "Risks and open questions",
];
const DECISION = "Features are plain text files under src";
const TIMESTAMP_ID = /^\d{8}T\d{9}Z(?:-\d+)?$/;
const VOLATILE_KEYS = new Set(["at", "created", "durationMs"]);
const FLOW_TIMEOUT_MILLISECONDS = 180_000;

let repo: TestRepo;
let twins = 0;

beforeEach(async () => {
  repo = await createRepo();
  repo.write("README.md", "# fixture\n");
  await repo.commitAll("base");
});

afterEach(() => {
  repo.dispose();
});

function normalised(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalised);
  if (typeof value === "string") return TIMESTAMP_ID.test(value) ? "<id>" : value;
  if (typeof value !== "object" || value === null) return value;
  const kept = Object.entries(value).filter(([key]) => !VOLATILE_KEYS.has(key));
  return Object.fromEntries(kept.map(([key, entry]) => [key, normalised(entry)]));
}

async function sameAsCli(tool: string, args: object, command: readonly string[]): Promise<Reported> {
  const twin = join(repo.parent, `twin-${++twins}`);
  cpSync(repo.root, twin, { recursive: true });
  try {
    const cli = await ari(repo, [...command, "--json"], { cwd: twin });
    const mcp = await callTool<unknown>(repo, tool, args);
    expect(cli.stdout, `ari ${command.join(" ")} printed nothing: ${cli.stderr}`).not.toBe("");
    expect(normalised(mcp.data)).toEqual(normalised(JSON.parse(cli.stdout)));
    expect(mcp.isError).toBe(cli.exitCode !== 0);
    return mcp;
  } finally {
    rmSync(twin, { force: true, recursive: true });
  }
}

function filledDesign(): string {
  const bodies: Record<string, string> = {
    "Acceptance criteria": "- AC-1: The feature file exists\n- AC-2: The feature file is documented",
  };
  const sections = SECTIONS.map((name) => `## ${name}\n${bodies[name] ?? `Text about ${name.toLowerCase()}.`}`);
  return `# ${TITLE}\n\n${sections.join("\n\n")}\n`;
}

function gateOf(checked: Checked, kind: string): Gate {
  const found = checked.gates.find((gate) => gate.gate === kind);
  if (found === undefined) throw new Error(`the stage has no ${kind} gate`);
  return found;
}

describe("the design flow over MCP", () => {
  test(
    "gives the documents of the CLI at every step that is a tool, with a person approving through the CLI",
    async () => {
      const created = await sameAsCli("ari_new", { pack: "feature", scope: ["src/**"], title: TITLE }, [
        "new",
        TITLE,
        "--pack",
        "feature",
        "--scope",
        "src/**",
      ]);
      expect(created.data as Created).toEqual({
        contractPath: `.ari/tasks/${ID}.md`,
        designs: [{ created: true, path: DESIGN }],
        id: ID,
        pack: "feature",
        status: "draft",
        title: TITLE,
      });
      repo.write(
        `.ari/tasks/${ID}.md`,
        contractText({
          checks: { feature: { run: "ls src/feature.txt" } },
          criteria: [
            { checks: ["feature"], id: "AC-1", text: "The feature file exists" },
            { checks: ["feature"], id: "AC-2", text: "The feature file is documented" },
          ],
          pack: "feature",
          scope: ["src/**"],
          title: TITLE,
        }),
      );
      await repo.commitAll("contract");

      await sameAsCli("ari_ready", { id: ID }, ["ready", ID]);
      await sameAsCli("ari_start", { id: ID }, ["start", ID]);

      const template = await sameAsCli("ari_check", {}, ["check"]);
      expect(template.isError).toBe(true);
      expect(gateOf(template.data as Checked, "artifact").details.length).toBeGreaterThan(SECTIONS.length);

      repo.write(DESIGN, filledDesign());
      const filled = await sameAsCli("ari_check", {}, ["check"]);
      expect(gateOf(filled.data as Checked, "artifact")).toMatchObject({ details: [], ok: true });
      expect(gateOf(filled.data as Checked, "approval").ok).toBe(false);

      const saved = await sameAsCli("ari_snapshot", { reason: "design ready" }, [
        "snapshot",
        "--reason",
        "design ready",
      ]);
      expect(saved.data).toMatchObject({ artifacts: [DESIGN], saved: true });
      const unchanged = await sameAsCli("ari_snapshot", { reason: "design ready" }, [
        "snapshot",
        "--reason",
        "design ready",
      ]);
      expect(unchanged.data).toMatchObject({ id: (saved.data as Saved).id, saved: false });
      await sameAsCli("ari_snapshot_list", {}, ["snapshot", "list"]);
      await sameAsCli("ari_snapshot_show", { id: (saved.data as Saved).id }, [
        "snapshot",
        "show",
        (saved.data as Saved).id,
      ]);

      await expectOk(repo, ["approve", ID]);

      const decision = await sameAsCli("ari_note", { global: true, kind: "decision", text: DECISION }, [
        "note",
        "--global",
        "--kind",
        "decision",
        DECISION,
      ]);
      expect(decision.data as Noted).toMatchObject({ entry: { kind: "decision" }, target: "knowledge" });
      await sameAsCli("ari_note", { text: "The loader is the risk" }, ["note", "The loader is the risk"]);
      const context = await sameAsCli("ari_context", {}, ["context"]);
      expect((context.data as { text: string }).text).toContain(DECISION);

      const designed = await sameAsCli("ari_done", {}, ["done"]);
      expect(designed.data as Done).toMatchObject({
        next: { stage: "implement" },
        outcome: "advanced",
        stage: "design",
      });
      expect((designed.data as Done).snapshot).toMatch(TIMESTAMP_ID);

      const implementing = await sameAsCli("ari_check", {}, ["check"]);
      expect(implementing).toMatchObject({ data: { ok: false, stage: "implement" }, isError: true });
      repo.write("src/feature.txt", "ready\n");
      const implemented = await sameAsCli("ari_done", {}, ["done"]);
      expect(implemented.data as Done).toMatchObject({ next: { stage: "review" }, outcome: "advanced" });

      const unreviewed = await sameAsCli("ari_done", {}, ["done"]);
      expect(unreviewed).toMatchObject({ data: { outcome: "failed", stage: "review" }, isError: true });
      await expectOk(repo, ["approve", ID]);
      const finished = await sameAsCli("ari_done", {}, ["done"]);
      expect(finished).toMatchObject({ data: { outcome: "done", stage: "review" }, isError: false });

      await sameAsCli("ari_list", {}, ["list"]);
      await sameAsCli("ari_show", { id: ID }, ["show", ID]);
      await sameAsCli("ari_next", {}, ["next"]);
    },
    FLOW_TIMEOUT_MILLISECONDS,
  );
});
