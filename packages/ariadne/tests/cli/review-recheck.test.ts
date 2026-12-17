import { beforeEach, describe, expect, test } from "bun:test";
import { ari, ariJson, expectOk, startedTask } from "../helpers/cli";
import { createRepo, perTestRepo } from "../helpers/git-repo";
import { inPty, type PtyRun } from "../helpers/pty";
import { answer, UNTRUSTED } from "../helpers/review";

type Gate = { gate: string; ok: boolean; summary: string; details: string[]; checks: { name: string }[] };
type Done = { outcome: string; attempts: number; gates: Gate[] };
type Shown = { task: { record: { stage: number; status: string; attempts: number } } };

const WRITING_REVIEW = "echo reviewed >> src/app.txt";
const READING_REVIEW = "test -f src/app.txt";
const SAVED_REVIEW = "grep -q saved src/app.txt";
const LATE_CHECK = "echo late >> src/late.txt";
const DURING = "the working tree changed while the review ran";
const AFTER = "the working tree changed while the gates after the review ran";
const PASS = '{"verdict":"pass","findings":[]}';
const TRUST_QUESTION = "Trust these commands";
const STAGES = {
  first: ["{ kind: review }", "{ kind: checks, select: all, expect: pass }", "{ kind: scope }"],
  judged: ['{ kind: artifact, path: "out/{id}.md", minBytes: 1 }', "{ kind: review }"],
  last: ["{ kind: checks, select: all, expect: pass }", "{ kind: scope }", "{ kind: review }"],
  only: ["{ kind: review }"],
};

const repo = perTestRepo(() => createRepo({ initialise: false }));

beforeEach(async () => {
  repo.write("README.md", "# fixture\n");
  repo.write("src/app.txt", "v1\n");
  for (const [name, gates] of Object.entries(STAGES)) repo.write(`.ari/packs/${name}.yaml`, pack(name, gates));
  await repo.commitAll("base");
  await expectOk(repo, ["install"]);
  await repo.commitAll("init");
});

function pack(name: string, gates: readonly string[]): string {
  return [
    `name: ${name}`,
    "description: A review command judges the change",
    "stages:",
    "  - name: implement",
    "    instruction: Implement it.",
    "    gates:",
    ...gates.map((gate) => `      - ${gate}`),
    "  - name: wrap-up",
    "    instruction: Wrap it up.",
    "    gates:",
    "      - { kind: scope }",
    "",
  ].join("\n");
}

function judge(script: string): Record<string, unknown> {
  const reviewer = { command: ["sh", "-c", script, "judge", "{prompt}"], roles: ["review"] };
  return { agents: { judge: reviewer }, review: { agent: "judge" } };
}

async function configuredTask(stages: keyof typeof STAGES, fields: Record<string, unknown>, check = "true") {
  const config = JSON.parse(repo.read(".ari/config.json"));
  repo.write(".ari/config.json", JSON.stringify({ ...config, ...fields }, null, 2));
  await repo.commitAll("reviewer");
  return startedTask(repo, {
    checks: { works: { run: check } },
    criteria: [{ checks: ["works"], id: "AC-1", text: "The change works" }],
    pack: stages,
    scope: ["src/**"],
    title: "Change the app",
  });
}

function reviewedTask(stages: keyof typeof STAGES, review: string, check = "true"): Promise<string> {
  return configuredTask(stages, { review: { command: review } }, check);
}

async function record(id: string): Promise<Shown["task"]["record"]> {
  return (await ariJson<Shown>(repo, ["task", id])).task.record;
}

async function done(): Promise<Done & { exitCode: number }> {
  const result = await ari(repo, ["done", "--json"]);
  return { ...(JSON.parse(result.stdout) as Done), exitCode: result.exitCode };
}

function doneWhileSaving(path: string, text: string): Promise<PtyRun> {
  return inPty(repo, ["done"], [{ act: () => repo.write(path, text), keys: ["y"], shown: TRUST_QUESTION }], UNTRUSTED);
}

describe("a review command that changes the working tree", () => {
  test.each([["first"], ["last"], ["only"]] as const)(
    "fails the review gate when the review is the %s gate, and ari done does not advance",
    async (stages) => {
      const id = await reviewedTask(stages, WRITING_REVIEW);

      const result = await done();

      const review = result.gates.find((gate) => gate.gate === "review");
      expect(result.exitCode).toBe(1);
      expect(result.outcome).toBe("failed");
      expect(review).toMatchObject({ ok: false, summary: DURING });
      expect(review?.checks.map((check) => check.name)).toEqual(["review"]);
      expect(await record(id)).toMatchObject({ attempts: 1, stage: 0, status: "active" });
    },
  );

  test("fails ari check the same way and records nothing", async () => {
    const id = await reviewedTask("last", WRITING_REVIEW);

    const checked = await ariJson<{ gates: Gate[] }>(repo, ["check"]);

    expect(checked.gates.at(-1)).toMatchObject({ gate: "review", ok: false, summary: DURING });
    expect(await record(id)).toMatchObject({ attempts: 0, stage: 0 });
  });
});

describe("a gate after the review that changes the working tree", () => {
  test("still fails the review gate with the message for the later gates", async () => {
    const id = await reviewedTask("first", READING_REVIEW, LATE_CHECK);

    const result = await done();

    expect(result.exitCode).toBe(1);
    expect(result.gates[0]).toMatchObject({ gate: "review", ok: false, summary: AFTER });
    expect(result.gates[1]).toMatchObject({ gate: "checks", ok: true });
    expect(await record(id)).toMatchObject({ stage: 0, status: "active" });
  });
});

describe("a review command that leaves the working tree alone", () => {
  test.each([["first"], ["last"], ["only"]] as const)("passes as the %s gate and advances", async (stages) => {
    const id = await reviewedTask(stages, READING_REVIEW);

    const result = await done();

    expect(result.exitCode).toBe(0);
    expect(result.gates.find((gate) => gate.gate === "review")).toMatchObject({
      ok: true,
      summary: "the review command passed",
    });
    expect(await record(id)).toMatchObject({ attempts: 0, stage: 1, status: "active" });
  });
});

describe("a file saved while a person is asked to trust the commands", () => {
  test.each([["first"], ["last"]] as const)(
    "is part of what a review command as the %s gate judges, so ari done advances",
    async (stages) => {
      const id = await reviewedTask(stages, SAVED_REVIEW);

      const run = await doneWhileSaving("src/app.txt", "saved\n");

      expect(run.transcript).not.toContain(DURING);
      expect(run.exitCode).toBe(0);
      expect(await record(id)).toMatchObject({ attempts: 0, stage: 1, status: "active" });
    },
  );

  test("is part of what a review agent judges, so ari done advances", async () => {
    const id = await configuredTask("last", judge(answer(PASS)));

    const run = await doneWhileSaving("src/app.txt", "saved\n");

    expect(run.transcript).not.toContain(DURING);
    expect(run.exitCode).toBe(0);
    expect(await record(id)).toMatchObject({ attempts: 0, stage: 1, status: "active" });
  });
});

describe("a review agent that passes while the working tree changes", () => {
  test("gives no verdict, so ari done spends no attempt", async () => {
    repo.write(".git/info/exclude", "out/\n");
    const touch = `for file in '${repo.root}'/out/*.md; do echo more >> "$file"; done`;
    const id = await configuredTask("judged", judge(`${touch}\n${answer(PASS)}`));
    repo.write(`out/${id}.md`, "notes\n");

    const result = await done();

    expect(result.exitCode).toBe(1);
    expect(result.outcome).toBe("unavailable");
    expect(result.gates.at(-1)).toMatchObject({
      details: [DURING],
      gate: "review",
      ok: false,
      summary: "the review agent judge gave no verdict",
    });
    expect(await record(id)).toMatchObject({ attempts: 0, stage: 0, status: "active" });
  });
});
