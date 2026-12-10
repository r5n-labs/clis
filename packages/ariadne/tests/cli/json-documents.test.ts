import { describe, expect, test } from "bun:test";
import { type AriResult, ari, expectOk } from "../helpers/cli";
import { designText, FEATURE_CRITERIA, SECTION_NAMES } from "../helpers/design";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { contractText } from "../helpers/tasks";

type Document = Record<string, unknown>;
type Gate = { gate: string; ok: boolean; details: string[] };

const TITLE = "Add the thing";
const ID = "add-the-thing";
const DESIGN = `.ari/designs/${ID}.md`;
const DECISION = "Features are plain text files under src";
const TIMESTAMP_ID = /^\d{8}T\d{9}Z(?:-\d+)?$/;
const FLOW_TIMEOUT_MILLISECONDS = 180_000;
const BRACE_GLOBS = ["src/{a,b}/**", "docs/**"];
const KEYS: Readonly<Record<string, readonly string[]>> = {
  block: ["id", "question", "status"],
  check: ["contractChanged", "gates", "gatesChanged", "ok", "stage", "task"],
  context: ["budget", "estimatedTokens", "knowledge", "omitted", "sections", "sha256", "task", "text"],
  done: ["attempts", "budget", "gates", "next", "outcome", "sleep", "stage", "task"],
  doneAdvanced: ["attempts", "budget", "gates", "next", "outcome", "sleep", "snapshot", "stage", "task"],
  list: ["invalid", "tasks"],
  new: ["contractPath", "designs", "id", "pack", "status", "title"],
  newPlain: ["contractPath", "id", "pack", "status", "title"],
  next: ["action", "commands", "instruction", "stage", "task"],
  note: ["entry", "target"],
  ready: ["id", "status"],
  search: ["matches", "query"],
  show: ["active", "instruction", "stage", "task"],
  snapshot: ["artifacts", "context", "id", "pack", "pruned", "saved", "stage", "status", "task", "warnings"],
  snapshotList: ["entries", "unreadable"],
  snapshotShow: ["entry", "integrity"],
  start: ["base", "id", "instruction", "stage"],
  taskNote: ["at", "index", "target", "task", "text"],
};

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

async function run(args: readonly string[]): Promise<{ result: AriResult; data: Document }> {
  const result = await ari(repo, [...args, "--json"]);
  expect(result.stdout, `ari ${args.join(" ")} printed nothing: ${result.stderr}`).not.toBe("");
  return { data: JSON.parse(result.stdout) as Document, result };
}

async function document(name: string, args: readonly string[], exitCode = 0): Promise<Document> {
  const { data, result } = await run(args);
  expect(result.exitCode, `ari ${args.join(" ")}: ${result.stderr}`).toBe(exitCode);
  expect(Object.keys(data).sort(), `the keys of ari ${args.join(" ")}`).toEqual([...(KEYS[name] ?? [])].sort());
  return data;
}

function gateOf(checked: Document, kind: string): Gate {
  const found = (checked.gates as Gate[]).find((gate) => gate.gate === kind);
  if (found === undefined) throw new Error(`the stage has no ${kind} gate`);
  return found;
}

function writeContract(id: string, title: string, pack: string): void {
  repo.write(
    `.ari/tasks/${id}.md`,
    contractText({
      checks: { feature: { run: "ls src/feature.txt" } },
      criteria: [
        { checks: ["feature"], id: "AC-1", text: "The feature file exists" },
        { checks: ["feature"], id: "AC-2", text: "The feature file is documented" },
      ],
      pack,
      scope: ["src/**"],
      title,
    }),
  );
}

describe("every command prints its JSON document", () => {
  test(
    "the design flow passes through the CLI, and each document keeps its keys",
    async () => {
      const created = await document("new", ["task", "--new", TITLE, "--pack", "feature", "--scope", "src/**"]);
      expect(created).toEqual({
        contractPath: `.ari/tasks/${ID}.md`,
        designs: [{ created: true, path: DESIGN }],
        id: ID,
        pack: "feature",
        status: "draft",
        title: TITLE,
      });
      writeContract(ID, TITLE, "feature");
      await repo.commitAll("contract");

      await document("ready", ["task", ID, "--ready"]);
      await document("start", ["task", ID, "--start"]);

      const template = await document("check", ["check"], 1);
      expect(gateOf(template, "artifact").details.length).toBeGreaterThan(SECTION_NAMES.length);

      repo.write(DESIGN, designText(TITLE, { "Acceptance criteria": FEATURE_CRITERIA }));
      const filled = await document("check", ["check"], 1);
      expect(gateOf(filled, "artifact")).toMatchObject({ details: [], ok: true });
      expect(gateOf(filled, "approval").ok).toBe(false);

      const saved = await document("snapshot", ["memory", "--snapshot", "--reason", "design ready"]);
      expect(saved).toMatchObject({ artifacts: [DESIGN], saved: true });
      const unchanged = await document("snapshot", ["memory", "--snapshot", "--reason", "design ready"]);
      expect(unchanged).toMatchObject({ id: saved.id, saved: false });
      const listed = await document("snapshotList", ["memory", "--snapshots"]);
      expect(listed.entries).toHaveLength(1);
      await document("snapshotShow", ["memory", "--snapshots", String(saved.id)]);

      await expectOk(repo, ["approve", ID]);

      const decision = await document("note", ["note", "--global", "--kind", "decision", DECISION]);
      expect(decision).toMatchObject({ entry: { kind: "decision" }, target: "knowledge" });
      const search = await document("search", ["memory", "--search", "features"]);
      expect(search.matches).toHaveLength(1);
      await document("taskNote", ["note", "The loader is the risk"]);
      const context = await document("context", ["context"]);
      expect(String(context.text)).toContain(DECISION);

      const designed = await document("doneAdvanced", ["done"]);
      expect(designed).toMatchObject({ next: { stage: "implement" }, outcome: "advanced", stage: "design" });
      expect(String(designed.snapshot)).toMatch(TIMESTAMP_ID);

      const implementing = await document("check", ["check"], 1);
      expect(implementing).toMatchObject({ ok: false, stage: "implement" });
      repo.write("src/feature.txt", "ready\n");
      const passing = await document("check", ["check"]);
      expect(passing.ok).toBe(true);
      const implemented = await run(["done"]);
      expect(implemented.result.exitCode).toBe(0);
      expect(implemented.data).toMatchObject({ next: { stage: "review" }, outcome: "advanced" });

      await document("done", ["done"], 1);
      await expectOk(repo, ["approve", ID]);
      const finished = await document("done", ["done"]);
      expect(finished).toMatchObject({ outcome: "done", stage: "review" });

      await document("list", ["task"]);
      await document("show", ["task", ID]);
      await document("next", ["next"]);
    },
    FLOW_TIMEOUT_MILLISECONDS,
  );

  test("each command accepts every option it documents", async () => {
    const plain = await document("newPlain", [
      "task",
      "--new",
      "Two globs",
      "--pack",
      "basic",
      "--scope",
      BRACE_GLOBS.join(","),
    ]);
    const id = String(plain.id);
    expect(Bun.YAML.parse(repo.read(`.ari/tasks/${id}.md`).split("---")[1] ?? "")).toMatchObject({
      scope: BRACE_GLOBS,
    });
    writeContract(id, "Two globs", "basic");
    await repo.commitAll("contract");
    await document("ready", ["task", id, "--ready"]);

    const ready = await document("list", ["task", "--status", "ready,active"]);
    expect((ready.tasks as { id: string }[]).map((task) => task.id)).toEqual([id]);
    await document("start", ["task", id, "--start"]);

    const fact = await document("note", [
      "note",
      "--global",
      "--kind",
      "fact",
      "--scope",
      "src/{a,b}/**",
      "Globs stay whole",
    ]);
    expect(fact).toMatchObject({ entry: { kind: "fact", scope: ["src/{a,b}/**"] }, target: "knowledge" });
    const searched = await document("search", ["memory", "--search", "globs", "--all"]);
    expect(searched.matches).toHaveLength(1);

    const context = await document("context", ["context", id, "--budget", "500"]);
    expect(context.task).toBe(id);

    const saved = await document("snapshot", [
      "memory",
      "--snapshot",
      "--reason",
      "before the risky part",
      "--task",
      id,
    ]);
    expect(saved).toMatchObject({ saved: true, task: id });
    const listed = await document("snapshotList", ["memory", "--snapshots", "--task", id]);
    expect(listed.entries).toHaveLength(1);
    await document("snapshotShow", ["memory", "--snapshots", String(saved.id)]);

    const blocked = await document("block", ["task", id, "--block", "Which format?"]);
    expect(blocked).toMatchObject({ id, question: "Which format?", status: "blocked" });
  });
});
