import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import type { GateResult } from "../../src/domain/types";
import { ari, ariJson, expectOk } from "../helpers/cli";
import { designText, FEATURE_CRITERIA, SECTION_NAMES } from "../helpers/design";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { type ContractFields, contractText } from "../helpers/tasks";

type NewResult = {
  contractPath: string;
  id: string;
  pack: string;
  status: string;
  title: string;
  designs?: { path: string; created: boolean }[];
};
type CheckResult = { ok: boolean; stage: string; task: string; contractChanged: boolean; gates: GateResult[] };
type DoneResult = {
  outcome: string;
  stage: string;
  gates: GateResult[];
  next: { stage: string; instruction: string } | null;
};
type NextResult = { action: string; stage: string | null; instruction: string };
type Failure = { error: { message: string; hint: string } };
type VerifyResult = { failed: string[]; tasks: { task: string; ok: boolean; problems: string[] }[] };

const PLACEHOLDER = "TODO(ari): write this section";
const FEATURE_CHECK = "ls src/feature.txt";
const LEAN_PACK = [
  "name: lean",
  "description: A short design",
  "stages:",
  "  - name: design",
  "    instruction: Write {id}.",
  "    gates:",
  '      - { kind: artifact, path: ".ari/designs/{id}.md", minBytes: 400, sections: [Summary, Decision] }',
  "",
].join("\n");

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function headings(text: string): string[] {
  return [...text.matchAll(/^## .+$/gm)].map((match) => match[0]);
}

function featureContract(overrides: Partial<ContractFields> = {}): ContractFields {
  return {
    checks: { feature: { run: FEATURE_CHECK } },
    criteria: [
      { checks: ["feature"], id: "AC-1", text: "The feature file exists" },
      { checks: ["feature"], id: "AC-2", text: "The feature file is documented" },
    ],
    pack: "feature",
    scope: ["src/**"],
    title: "Add the thing",
    ...overrides,
  };
}

function design(overrides: Record<string, string> = {}): string {
  return designText("Add the thing", { "Acceptance criteria": FEATURE_CRITERIA, ...overrides });
}

async function startedFeature(fields: ContractFields = featureContract()): Promise<string> {
  const created = await ariJson<NewResult>(repo, [
    "task",
    "--new",
    fields.title,
    "--pack",
    "feature",
    "--scope",
    "src/**",
  ]);
  repo.write(created.contractPath, contractText(fields));
  await repo.commitAll(`contract ${created.id}`);
  await expectOk(repo, ["task", created.id, "--ready"]);
  await expectOk(repo, ["task", created.id, "--start"]);
  return created.id;
}

function artifact(result: CheckResult | DoneResult): GateResult {
  const found = result.gates.find((gate) => gate.gate === "artifact");
  if (found === undefined) throw new Error("the stage has no artifact gate");
  return found;
}

function gateOf(result: CheckResult | DoneResult, kind: GateResult["gate"]): GateResult {
  const found = result.gates.find((gate) => gate.gate === kind);
  if (found === undefined) throw new Error(`the stage has no ${kind} gate`);
  return found;
}

describe("ari task --new for a pack whose artifact has sections", () => {
  test("writes the design template and names the file in the JSON result", async () => {
    const created = await ariJson<NewResult>(repo, ["task", "--new", "Add the thing", "--pack", "feature"]);

    expect(created).toEqual({
      contractPath: ".ari/tasks/add-the-thing.md",
      designs: [{ created: true, path: ".ari/designs/add-the-thing.md" }],
      id: "add-the-thing",
      pack: "feature",
      status: "draft",
      title: "Add the thing",
    });
    const text = repo.read(".ari/designs/add-the-thing.md");
    expect(text).toStartWith("# Add the thing\n\n## Problem\n<!--\n");
    expect(headings(text)).toEqual(SECTION_NAMES.map((name) => `## ${name}`));
    expect(text.split(PLACEHOLDER)).toHaveLength(SECTION_NAMES.length + 1);
    expect(text).toContain("List the committed knowledge entries you consulted by id");
  });

  test("names the file in the text output", async () => {
    const created = await expectOk(repo, ["task", "--new", "Add the thing", "--pack", "feature"]);

    expect(created.stdout).toBe(
      [
        'Created task "add-the-thing" at .ari/tasks/add-the-thing.md',
        "Wrote the design template to .ari/designs/add-the-thing.md",
        "Complete its scope, criteria and checks, then run 'ari task add-the-thing --start'",
        "'ari run --all' runs only committed tasks: commit .ari/tasks/add-the-thing.md and .ari/tasks/add-the-thing.json on this branch (merge ari/integration into it first if it holds work you have not merged), and the next run carries them onto ari/integration",
        "",
      ].join("\n"),
    );
  });

  test("never overwrites a design that exists", async () => {
    repo.write(".ari/designs/add-the-thing.md", "My own notes.\n");

    const created = await ariJson<NewResult>(repo, ["task", "--new", "Add the thing", "--pack", "feature"]);

    expect(created.designs).toEqual([{ created: false, path: ".ari/designs/add-the-thing.md" }]);
    expect(repo.read(".ari/designs/add-the-thing.md")).toBe("My own notes.\n");
    const text = await expectOk(repo, ["task", "--new", "Add the thing again", "--pack", "feature"]);
    expect(text.stdout).toContain("Wrote the design template to .ari/designs/add-the-thing-again.md");
  });

  test("keeps a text output that names an existing design as one that was left alone", async () => {
    repo.write(".ari/designs/add-the-thing.md", "My own notes.\n");

    const created = await expectOk(repo, ["task", "--new", "Add the thing", "--pack", "feature"]);

    expect(created.stdout).toContain("Kept the existing design at .ari/designs/add-the-thing.md");
  });

  test("refuses to write through a symbolic link, so a template never lands outside the repository", async () => {
    const outside = join(repo.parent, "outside");
    mkdirSync(outside);
    mkdirSync(join(repo.root, ".ari"), { recursive: true });
    symlinkSync(outside, join(repo.root, ".ari/designs"));

    const refused = await ari(repo, ["task", "--new", "Add the thing", "--pack", "feature", "--json"]);

    expect(refused.exitCode).toBe(1);
    expect((JSON.parse(refused.stdout) as Failure).error.message).toBe(
      "Cannot write the design template to .ari/designs/add-the-thing.md: a directory on its way is a symbolic link",
    );
    expect(readdirSync(outside)).toEqual([]);
  });

  test("scaffolds the sections of a project pack after the standard ones", async () => {
    repo.write(".ari/packs/lean.yaml", LEAN_PACK);

    const created = await ariJson<NewResult>(repo, ["task", "--new", "Slim", "--pack", "lean"]);

    expect(created.designs).toEqual([{ created: true, path: ".ari/designs/slim.md" }]);
    expect(headings(repo.read(".ari/designs/slim.md"))).toEqual([
      ...SECTION_NAMES.map((name) => `## ${name}`),
      "## Summary",
    ]);
  });

  test.each(["basic", "sdlc", "spike"])("leaves the %s pack exactly as it was", async (pack) => {
    const created = await ariJson<NewResult>(repo, ["task", "--new", "Plain task", "--pack", pack]);

    expect(Object.keys(created).sort()).toEqual(["contractPath", "id", "pack", "status", "title"]);
    expect(existsSync(join(repo.root, ".ari/designs"))).toBe(false);
    const text = await expectOk(repo, ["task", "--new", "Another plain task", "--pack", pack]);
    expect(text.stdout).toBe(
      [
        'Created task "another-plain-task" at .ari/tasks/another-plain-task.md',
        "Complete its scope, criteria and checks, then run 'ari task another-plain-task --start'",
        "'ari run --all' runs only committed tasks: commit .ari/tasks/another-plain-task.md and .ari/tasks/another-plain-task.json on this branch (merge ari/integration into it first if it holds work you have not merged), and the next run carries them onto ari/integration",
        "",
      ].join("\n"),
    );
  });
});

describe("the design stage of the feature pack", () => {
  test("tells the agent that the design is the work item", async () => {
    const id = await startedFeature();

    const next = await ariJson<NextResult>(repo, ["next"]);

    expect(next).toMatchObject({ action: "continue", stage: "design" });
    expect(next.instruction).toBe(
      `The design in .ari/designs/${id}.md is the work item: fill in every section (list the knowledge entries you consulted by id under Context), make 'Acceptance criteria' list exactly the ids of the contract's criteria, then ask a human to approve it. Do not change code in this stage.`,
    );
  });

  test("fails the template with every empty section and every criterion that the design lacks", async () => {
    const id = await startedFeature();

    const checked = await ariJson<CheckResult>(repo, ["check"]);

    expect(checked).toMatchObject({ ok: false, stage: "design" });
    expect(artifact(checked).summary).toBe(`.ari/designs/${id}.md has 9 problems`);
    expect(artifact(checked).details).toEqual([
      ...SECTION_NAMES.map(
        (name) => `Fill the section '${name}' in .ari/designs/${id}.md: replace the placeholder '${PLACEHOLDER}'`,
      ),
      `Add '- AC-1: <what must be true>' under 'Acceptance criteria' in .ari/designs/${id}.md; the contract has AC-1`,
      `Add '- AC-2: <what must be true>' under 'Acceptance criteria' in .ari/designs/${id}.md; the contract has AC-2`,
    ]);
    const text = await ari(repo, ["check"]);
    expect(text.exitCode).toBe(1);
    expect(text.stdout).toContain(`FAIL artifact: .ari/designs/${id}.md has 9 problems`);
    expect(text.stdout).toContain(
      `    - Fill the section 'Decision' in .ari/designs/${id}.md: replace the placeholder`,
    );
  });

  test("names an empty, a missing and a mismatched part together, and passes once they are fixed", async () => {
    const id = await startedFeature();
    const partial = design({
      "Acceptance criteria": "- AC-2: The feature file is documented\n- AC-9: Invented",
      Decision: "",
    }).replace(/## Options\n.*\n\n/, "");
    repo.write(`.ari/designs/${id}.md`, partial);

    const failing = artifact(await ariJson<CheckResult>(repo, ["check"]));

    expect(failing.details).toEqual([
      `Add the section 'Options' to .ari/designs/${id}.md`,
      `Fill the section 'Decision' in .ari/designs/${id}.md`,
      `Add '- AC-1: <what must be true>' under 'Acceptance criteria' in .ari/designs/${id}.md; the contract has AC-1`,
      `Remove AC-9 from 'Acceptance criteria' in .ari/designs/${id}.md, or add it to the criteria of .ari/tasks/${id}.md; the contract lacks AC-9`,
    ]);

    repo.write(`.ari/designs/${id}.md`, design());
    const passing = await ariJson<CheckResult>(repo, ["check"]);

    expect(artifact(passing)).toMatchObject({
      details: [],
      ok: true,
      summary: expect.stringContaining("7 required sections filled, 2 criteria traced"),
    });
    expect(gateOf(passing, "approval")).toMatchObject({ ok: false });
  });

  test("combines the minimum size with the sections", async () => {
    repo.write(".ari/packs/lean.yaml", LEAN_PACK);
    await repo.commitAll("lean pack");
    const created = await ariJson<NewResult>(repo, ["task", "--new", "Slim", "--pack", "lean"]);
    repo.write(created.contractPath, contractText(featureContract({ pack: "lean", title: "Slim" })));
    await repo.commitAll("contract");
    await expectOk(repo, ["task", created.id, "--ready"]);
    await expectOk(repo, ["task", created.id, "--start"]);
    repo.write(`.ari/designs/${created.id}.md`, "## Summary\nShort.\n\n## Decision\nShorter.\n");

    const checked = await ariJson<CheckResult>(repo, ["check"]);

    expect(artifact(checked).details).toEqual([`.ari/designs/${created.id}.md has 40 bytes; it needs at least 400`]);
    repo.write(`.ari/designs/${created.id}.md`, `## Summary\n${"Long. ".repeat(100)}\n\n## Decision\nDone.\n`);
    expect(artifact(await ariJson<CheckResult>(repo, ["check"]))).toMatchObject({ details: [], ok: true });
  });

  test("goes from approval to the implement stage, and a change to the design after approval blocks it", async () => {
    const id = await startedFeature();
    repo.write(`.ari/designs/${id}.md`, design());
    await expectOk(repo, ["approve", id]);
    expect((await ariJson<CheckResult>(repo, ["check"])).ok).toBe(true);

    repo.write(`.ari/designs/${id}.md`, `${design()}\nOne more thought.\n`);

    const stale = await ariJson<DoneResult>(repo, ["done"]);
    expect(stale.outcome).toBe("waiting");
    expect(artifact(stale).ok).toBe(true);
    expect(gateOf(stale, "approval")).toMatchObject({
      ok: false,
      summary: `the working tree changed after Ari Tester approved stage design; a human runs 'ari approve ${id}' again`,
    });

    await expectOk(repo, ["approve", id]);
    const advanced = await ariJson<DoneResult>(repo, ["done"]);
    expect(advanced).toMatchObject({ next: { stage: "implement" }, outcome: "advanced", stage: "design" });
    expect(advanced.gates.map((gate) => gate.gate)).toEqual(["artifact", "approval", "scope"]);
  });

  test("keeps an approval from outliving a change to the contract", async () => {
    const id = await startedFeature();
    repo.write(`.ari/designs/${id}.md`, design());
    await expectOk(repo, ["approve", id]);
    const contract = repo.read(`.ari/tasks/${id}.md`);
    repo.write(`.ari/tasks/${id}.md`, `${contract}\nA new constraint.\n`);

    const checked = await ariJson<CheckResult>(repo, ["check"]);
    expect(checked.contractChanged).toBe(true);
    const refused = await ariJson<Failure>(repo, ["done"]);
    expect(refused.error.message).toBe(`The contract of "${id}" changed after it was frozen`);
    expect(refused.error.hint).toBe(
      `Ask a person to accept the change ('ari approve ${id} --contract --reason <text>')`,
    );
    const approval = await ariJson<Failure>(repo, ["approve", id]);
    expect(approval.error.message).toBe(`The contract of "${id}" changed after it was frozen`);

    await expectOk(repo, ["approve", id, "--contract", "--reason", "Add a constraint"]);

    const amended = await ariJson<CheckResult>(repo, ["check"]);
    expect(amended.contractChanged).toBe(false);
    expect(gateOf(amended, "approval").summary).toBe(`stage design has no approval; a human runs 'ari approve ${id}'`);
  });

  test("asks for the design to follow the contract when a criterion is added after the design passed", async () => {
    const id = await startedFeature();
    repo.write(`.ari/designs/${id}.md`, design());
    await expectOk(repo, ["approve", id]);
    await expectOk(repo, ["done"]);
    const added = featureContract({
      criteria: [
        ...(featureContract().criteria ?? []),
        { checks: ["feature"], id: "AC-3", text: "A third thing holds" },
      ],
    });
    repo.write(`.ari/tasks/${id}.md`, contractText(added));

    const refused = await ariJson<Failure>(repo, ["done"]);

    expect(refused.error.message).toBe(`The contract of "${id}" changed after it was frozen`);
    expect((await ariJson<CheckResult>(repo, ["check"])).contractChanged).toBe(true);
  });
});

describe("the implement and review stages of the feature pack", () => {
  test("run the gates of the sdlc pack and finish the task", async () => {
    const id = await startedFeature();
    repo.write(`.ari/designs/${id}.md`, design());
    await expectOk(repo, ["approve", id]);
    const design1 = await ariJson<DoneResult>(repo, ["done"]);
    expect(design1.next?.instruction).toBe("Implement the approved design inside the scope until every check passes.");

    const implementing = await ariJson<CheckResult>(repo, ["check"]);
    expect(implementing.gates.map((gate) => gate.gate)).toEqual([
      "criteria",
      "checks",
      "invariants",
      "scope",
      "locked",
    ]);
    expect(implementing.ok).toBe(false);
    repo.write("src/feature.txt", "ready\n");
    const implemented = await ariJson<DoneResult>(repo, ["done"]);
    expect(implemented).toMatchObject({ outcome: "advanced", stage: "implement" });
    expect(implemented.next).toEqual({
      instruction: "Get the change reviewed: run the review command or ask a human to approve it.",
      stage: "review",
    });

    const unreviewed = await ariJson<DoneResult>(repo, ["done"]);
    expect(unreviewed.outcome).toBe("waiting");
    expect(unreviewed.gates.map((gate) => [gate.gate, gate.ok])).toEqual([
      ["review", false],
      ["checks", true],
      ["invariants", true],
      ["scope", true],
      ["locked", true],
    ]);
    await expectOk(repo, ["approve", id]);
    expect(await ariJson<DoneResult>(repo, ["done"])).toMatchObject({ outcome: "done", stage: "review" });

    await repo.commitAll("finish the feature");
    const verified = await ariJson<VerifyResult>(repo, ["verify", "--all"]);
    expect(verified).toMatchObject({ failed: [], tasks: [{ ok: true, problems: [], task: id }] });
  });
});
