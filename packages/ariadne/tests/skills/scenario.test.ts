import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { GateResult } from "../../src/domain/types";
import { SKILLS } from "../../src/services/skills/registry";
import { ari, ariJson, expectOk } from "../helpers/cli";
import { createRepo, type TestRepo } from "../helpers/git-repo";
import { type ContractFields, contractText } from "../helpers/tasks";

type NewResult = { id: string; contractPath: string; designs: { path: string; created: boolean }[] };
type CheckResult = { ok: boolean; stage: string; gates: GateResult[] };
type DoneResult = { outcome: string; stage: string; next: { stage: string } | null };
type Saved = { saved: boolean; id: string; task: string; context: { knowledge: string[] } };
type Listing = { entries: { id: string; kind: string; trigger: string; reason: string | null }[] };
type Shown = { entry: { context: { text: string } } };
type Review = { ok: boolean; verdict: string | null };
type Verified = { failed: string[] };
type ContextPack = { text: string };
type Search = { matches: { entry: { id: string; kind: string; text: string } }[] };

const TITLE = "Add profile inheritance";
const TASK = "add-profile-inheritance";
const DESIGN = `.ari/designs/${TASK}.md`;
const DECISION = "Profiles inherit by merging the parent environment before the child's";
const SECTIONS = [
  "Problem",
  "Context",
  "Options",
  "Decision",
  "Acceptance criteria",
  "Scope",
  "Risks and open questions",
];
const REVIEW_PASS =
  '{"verdict":"pass","findings":[{"severity":"info","file":null,"line":null,"summary":"Reads well"}]}';

let repo: TestRepo;
let knowledgeId = "none";

beforeEach(async () => {
  repo = await createRepo({ initialise: false });
  repo.write("README.md", "# fixture\n");
  await repo.commitAll("base");
});

afterEach(() => {
  repo.dispose();
});

function prescribes(skill: string, mention: string): void {
  const found = SKILLS.find((candidate) => candidate.name === skill);
  expect({ mention, prescribed: found?.text.includes(mention) ?? false, skill }).toEqual({
    mention,
    prescribed: true,
    skill,
  });
}

function contract(): ContractFields {
  return {
    checks: { docs: { run: "test -f src/profiles/README.txt" }, merge: { run: "test -f src/profiles/merge.txt" } },
    criteria: [
      { checks: ["merge"], id: "AC-1", text: "A child profile's values override its parent's" },
      { checks: ["docs"], id: "AC-2", text: "Inheritance is documented" },
    ],
    pack: "feature",
    scope: ["src/profiles/**"],
    title: TITLE,
  };
}

function design(): string {
  const bodies: Record<string, string> = {
    "Acceptance criteria": "- AC-1: A child profile's values override its parent's\n- AC-2: Inheritance is documented",
    Context: `- ${knowledgeId}: profiles are merged in one place`,
    Decision: `${DECISION}, because that keeps the child's values on top.`,
    Options: "1. Merge the parent first: cheap and predictable.\n2. Merge lazily on read: flexible but slower.",
  };
  const sections = SECTIONS.map(
    (name) => `## ${name}\n${bodies[name] ?? `What the design says about ${name.toLowerCase()}.`}`,
  );
  return `# ${TITLE}\n\n${sections.join("\n\n")}\n`;
}

function configureReviewAgent(): void {
  const config = JSON.parse(repo.read(".ari/config.json"));
  const answer = `cat <<'ARI_EOF'\n${REVIEW_PASS}\nARI_EOF`;
  repo.write(
    ".ari/config.json",
    JSON.stringify(
      {
        ...config,
        agents: { judge: { command: ["sh", "-c", answer, "judge", "{prompt}"], roles: ["review"] } },
        review: { agent: "judge", command: null },
      },
      null,
      2,
    ),
  );
}

function artifactOf(result: CheckResult): GateResult {
  const found = result.gates.find((gate) => gate.gate === "artifact");
  if (found === undefined) throw new Error("the stage has no artifact gate");
  return found;
}

describe("the sequence that the skills prescribe, from request to a reviewed feature", () => {
  test("goes from ari install to a done task, leaving records, ledger entries and knowledge behind", async () => {
    await expectOk(repo, ["init", "--skills", "claude"]);
    for (const skill of SKILLS) {
      expect(existsSync(join(repo.root, ".claude/skills", skill.name, "SKILL.md"))).toBe(true);
    }
    configureReviewAgent();
    await repo.commitAll("set up ari");

    prescribes("ariadne-design", "ari knowledge search");
    const none = await expectOk(repo, ["knowledge", "search", "profile", "inheritance"]);
    expect(none.stdout).toContain("No knowledge entry matches");
    await expectOk(repo, ["note", "--global", "--kind", "fact", "Profiles are merged in one place, the loader"]);
    knowledgeId =
      (await ariJson<Search>(repo, ["knowledge", "search", "profiles", "merged"])).matches[0]?.entry.id ?? "none";
    expect(knowledgeId).not.toBe("none");
    await repo.commitAll("knowledge");

    prescribes("ariadne-design", "ari new");
    prescribes("ariadne-contract", "--pack <pack>");
    const created = await ariJson<NewResult>(repo, ["new", TITLE, "--pack", "feature", "--scope", "src/profiles/**"]);
    expect(created).toMatchObject({ designs: [{ created: true, path: DESIGN }], id: TASK });
    repo.write(created.contractPath, contractText(contract()));

    prescribes("ariadne-contract", "ari ready");
    prescribes("ariadne-contract", "ari start");
    await expectOk(repo, ["ready", TASK]);
    await repo.commitAll("contract");
    await expectOk(repo, ["start", TASK]);

    prescribes("ariadne", "ari next");
    const next = await expectOk(repo, ["next"]);
    expect(next.stdout).toContain(`The design in ${DESIGN} is the work item`);

    prescribes("ariadne-design", "ari check");
    const empty = await ariJson<CheckResult>(repo, ["check"]);
    expect(empty).toMatchObject({ ok: false, stage: "design" });
    const emptySections = artifactOf(empty).details.filter((line) => line.startsWith("Fill the section"));
    expect(emptySections).toHaveLength(SECTIONS.length);
    expect(artifactOf(empty).details.filter((line) => line.startsWith("Add '- AC-"))).toHaveLength(2);

    repo.write(DESIGN, design());
    const filled = await ariJson<CheckResult>(repo, ["check"]);
    expect(artifactOf(filled)).toMatchObject({ details: [], ok: true });
    expect(filled.gates.find((gate) => gate.gate === "approval")?.ok).toBe(false);

    prescribes("ariadne-design", 'ari snapshot --reason "design ready"');
    const saved = await ariJson<Saved>(repo, ["snapshot", "--reason", "design ready"]);
    expect(saved).toMatchObject({ saved: true, task: TASK });
    expect(saved.context.knowledge).toContain(knowledgeId);
    expect(existsSync(join(repo.root, ".git/ari/snapshots", `${saved.id}.json`))).toBe(true);

    prescribes("ariadne-design", "ask the person to run `ari approve");
    const approved = await ari(repo, ["approve", TASK]);
    expect(approved.exitCode).toBe(0);
    expect(approved.stdout).toContain(`Approved stage design of "${TASK}" as Ari Tester`);

    prescribes("ariadne-design", 'ari note --global --kind decision "');
    await expectOk(repo, ["note", "--global", "--kind", "decision", `${DECISION}, so a child's values win.`]);
    const decisions = await ariJson<Search>(repo, ["knowledge", "search", "profiles", "inherit", "merging"]);
    expect(decisions.matches.some(({ entry }) => entry.kind === "decision" && entry.text.includes(DECISION))).toBe(
      true,
    );
    expect(readdirSync(join(repo.root, ".ari/knowledge")).length).toBe(2);

    prescribes("ariadne-design", "ari done");
    const designed = await ariJson<DoneResult>(repo, ["done"]);
    expect(designed).toMatchObject({ next: { stage: "implement" }, outcome: "advanced", stage: "design" });

    prescribes("ariadne-memory", "ari context");
    const pack = await ariJson<ContextPack>(repo, ["context"]);
    expect(pack.text).toContain(DECISION);

    prescribes("ariadne-implement", "ari check");
    const failing = await ariJson<CheckResult>(repo, ["check"]);
    expect(failing).toMatchObject({ ok: false, stage: "implement" });
    repo.write("src/profiles/merge.txt", "parent first, then child\n");
    repo.write("src/profiles/README.txt", "Profiles may declare extends.\n");
    expect((await ariJson<CheckResult>(repo, ["check"])).ok).toBe(true);
    const implemented = await ariJson<DoneResult>(repo, ["done"]);
    expect(implemented).toMatchObject({ next: { stage: "review" }, outcome: "advanced", stage: "implement" });

    prescribes("ariadne-review", "ari review");
    const reviewed = await ariJson<Review>(repo, ["review"]);
    expect(reviewed).toMatchObject({ ok: true, verdict: "pass" });
    prescribes("ariadne-review", "ari done");
    const finished = await ariJson<DoneResult>(repo, ["done"]);
    expect(finished).toMatchObject({ outcome: "done", stage: "review" });

    const record = JSON.parse(repo.read(`.ari/tasks/${TASK}.json`)) as { status: string; stage: number };
    expect(record.status).toBe("done");
    const ledger = await ariJson<Listing>(repo, ["snapshot", "list", "--task", TASK]);
    const triggers = ledger.entries.map((entry) => entry.trigger);
    expect(triggers).toContain("manual");
    expect(triggers).toContain("stage");
    expect(ledger.entries.find((entry) => entry.id === saved.id)?.reason).toBe("design ready");

    prescribes("ariadne-memory", "ari snapshot show");
    const shown = await ariJson<Shown>(repo, ["snapshot", "show", saved.id]);
    expect(shown.entry.context.text).toContain(TITLE);

    prescribes("ariadne-memory", "ari sleep --if-due");
    expect((await ari(repo, ["sleep", "--if-due"])).exitCode).toBe(0);

    await repo.commitAll("finish the feature");
    expect((await ariJson<Verified>(repo, ["verify", "--all"])).failed).toEqual([]);
  });
});
