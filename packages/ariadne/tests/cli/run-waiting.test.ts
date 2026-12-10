import { describe, expect, test } from "bun:test";
import { ari, expectOk } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import {
  featureContract,
  featureTask,
  PASS_VERDICT,
  record,
  runTask,
  type StandIn,
  stageScript,
  standInAgent,
  standInReviewer,
} from "../helpers/run";

const NOTE = "Split the parser section";

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

async function readyFeature(): Promise<{ id: string; agent: StandIn; reviewer: StandIn }> {
  const id = "add-the-thing";
  const agent = standInAgent(repo, stageScript(id));
  const reviewer = standInReviewer(repo, `echo '${PASS_VERDICT}'`);
  await repo.commitAll("agents");
  expect(await featureTask(repo)).toBe(id);
  return { agent, id, reviewer };
}

function waitingReason(id: string): string {
  return `Stage design of ${id} waits for a person: ask a person to run 'ari approve ${id}'.`;
}

function contractReason(id: string): string {
  return `The contract or gates of ${id} changed after they were frozen: ask a person to run 'ari approve ${id} --contract --reason <text>'.`;
}

describe("ari run at a stage that waits for a person", () => {
  test("ends waiting after the design turn, starts no turn while it waits, and settles after an approval", async () => {
    const { agent, id } = await readyFeature();

    const first = await runTask(repo, ["--task", id]);

    expect(first.exitCode).toBe(1);
    expect(first.report).toMatchObject({
      outcome: "waiting",
      reason: waitingReason(id),
      settles: [],
      waitsFor: "approval",
    });
    expect(first.report.turns).toEqual([
      expect.objectContaining({ ended: "finished", outcome: "waiting", settled: true, stage: "design" }),
    ]);
    expect(agent.prompts()).toHaveLength(1);
    expect(record(repo, id).attempts).toBe(0);

    for (const args of [["--task", id], []]) {
      const again = await runTask(repo, args);
      expect(again.exitCode).toBe(1);
      expect(again.report).toMatchObject({ outcome: "waiting", turns: [], waitsFor: "approval" });
    }
    expect(agent.prompts()).toHaveLength(1);

    await expectOk(repo, ["approve", id]);
    const approved = await runTask(repo, ["--task", id]);

    expect(approved.exitCode).toBe(0);
    expect(approved.report.outcome).toBe("done");
    expect(approved.report.settles).toEqual([
      expect.objectContaining({ failing: [], outcome: "advanced", stage: "design" }),
    ]);
    const prompts = agent.prompts();
    expect(prompts).toHaveLength(3);
    expect(prompts[1]).toContain("Current stage: implement.");
    expect(prompts.slice(1).some((prompt) => prompt.includes("Current stage: design."))).toBe(false);
    expect(record(repo, id).status).toBe("done");
  });

  test("gives one design turn for a person's note, with the note in its prompt", async () => {
    const { agent, id } = await readyFeature();
    await runTask(repo, ["--task", id]);
    await expectOk(repo, ["note", NOTE]);

    const noted = await runTask(repo, ["--task", id]);
    const after = await runTask(repo, ["--task", id]);

    expect(noted.report).toMatchObject({ outcome: "waiting", waitsFor: "approval" });
    expect(noted.report.turns).toEqual([expect.objectContaining({ outcome: "waiting", stage: "design" })]);
    const prompts = agent.prompts();
    expect(prompts).toHaveLength(2);
    expect(prompts[1]).toContain(`## Notes since the stage waited\n- ${NOTE}`);
    expect(after.report.turns).toEqual([]);
    expect(agent.prompts()).toHaveLength(2);
  });

  test("starts no turn for a note written inside an unattended run", async () => {
    const id = "add-the-thing";
    const agent = standInAgent(repo, `${stageScript(id)}; ari note "I wrote the design"`);
    standInReviewer(repo, `echo '${PASS_VERDICT}'`);
    await repo.commitAll("agents");
    expect(await featureTask(repo)).toBe(id);

    const first = await runTask(repo, ["--task", id]);
    const notes = (): { by?: string; text: string }[] => record(repo, id).notes as { by?: string; text: string }[];
    expect(first.report.outcome).toBe("waiting");
    expect(notes()).toEqual([expect.objectContaining({ by: "run", text: "I wrote the design" })]);
    const written = await ari(repo, ["note", "Written inside a run"], { env: { ARI_RUN: "20261209T120000000Z" } });
    expect(written.exitCode).toBe(0);
    expect(notes().at(-1)).toMatchObject({ by: "run", text: "Written inside a run" });

    const quiet = await runTask(repo, ["--task", id]);

    expect(quiet.report).toMatchObject({ outcome: "waiting", turns: [], waitsFor: "approval" });
    expect(agent.prompts()).toHaveLength(1);
  });
});

describe("ari run when the contract changed after it was frozen", () => {
  test("ends waiting for a person before any turn", async () => {
    const agent = standInAgent(repo, "true");
    await repo.commitAll("agent");
    const id = await featureTask(repo, featureContract({ pack: "basic" }), { start: true });
    repo.write(`.ari/tasks/${id}.md`, `${repo.read(`.ari/tasks/${id}.md`)}\nOne more line.\n`);

    const { exitCode, report } = await runTask(repo, ["--task", id]);

    expect(exitCode).toBe(1);
    expect(report).toMatchObject({ outcome: "waiting", reason: contractReason(id), turns: [], waitsFor: "contract" });
    expect(agent.prompts()).toHaveLength(0);
  });

  test("ends waiting for a person after the turn in which the agent changed it", async () => {
    const id = "add-the-thing";
    const agent = standInAgent(repo, `printf 'One more line.\\n' >> .ari/tasks/${id}.md`);
    await repo.commitAll("agent");
    expect(await featureTask(repo, featureContract({ pack: "basic" }), { start: true })).toBe(id);

    const { exitCode, report } = await runTask(repo, ["--task", id]);

    expect(exitCode).toBe(1);
    expect(report).toMatchObject({ outcome: "waiting", reason: contractReason(id), waitsFor: "contract" });
    expect(report.turns).toEqual([expect.objectContaining({ outcome: "waiting", settled: false })]);
    expect(agent.prompts()).toHaveLength(1);
    expect(record(repo, id)).toMatchObject({ attempts: 0, status: "active" });
  });
});
