import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { GateResult } from "../../src/domain/types";
import { treeHash } from "../../src/services/repo";
import { RECORD_GLOB } from "../../src/services/store";
import { ari, ariJson, expectOk } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { FEATURE_CHECK, featureContract, featureDesign, featureTask, record } from "../helpers/run";

type DoneResult = {
  task: string;
  stage: string;
  outcome: string;
  attempts: number;
  budget: number;
  gates: GateResult[];
  next: unknown;
  sleep: unknown;
};
type History = { type: string; stage: string | null }[];
type LastFailure = { stage: string; treeHash: string; at: string } | null;

const DONE_KEYS = ["attempts", "budget", "gates", "next", "outcome", "sleep", "stage", "task"];

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function waitingSentence(id: string, stage: string): string {
  return `Stage ${stage} of ${id} waits for a person: ask a person to run 'ari approve ${id}' in ${repo.root}. No attempt was spent; stop here.`;
}

function journalEvents(id: string): { type: string; detail: Record<string, unknown> }[] {
  const directory = join(repo.root, ".git", "ari", "journal");
  const file = readdirSync(directory).find((name) => name.startsWith(`${id}.`));
  if (file === undefined) return [];
  return readFileSync(join(directory, file), "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
}

async function done(): Promise<{ exitCode: number; result: DoneResult }> {
  const finished = await ari(repo, ["done", "--json"]);
  return { exitCode: finished.exitCode, result: JSON.parse(finished.stdout) as DoneResult };
}

describe("ari done at a stage that only a person can pass", () => {
  test("waits without spending an attempt, also after a stale approval, and finishes after approvals", async () => {
    const id = await featureTask(
      repo,
      featureContract({
        budget: { attempts: 1 },
        checks: { feature: { run: `${FEATURE_CHECK} && ari note "The check ran"` } },
      }),
      { start: true },
    );
    repo.write(`.ari/designs/${id}.md`, featureDesign());

    for (let round = 0; round < 5; round++) {
      const { exitCode, result } = await done();
      expect(exitCode).toBe(1);
      expect(Object.keys(result).sort()).toEqual(DONE_KEYS);
      expect(result).toMatchObject({ attempts: 0, outcome: "waiting", stage: "design" });
    }
    const waiting = record(repo, id);
    expect(waiting).toMatchObject({ attempts: 0, status: "active" });
    expect((waiting.history as History).map((event) => event.type)).not.toContain("failed");
    expect((waiting.history as History).map((event) => event.type)).not.toContain("blocked");
    const failure = waiting.lastFailure as LastFailure;
    expect(failure?.stage).toBe("design");
    expect(failure?.treeHash).toBe(await treeHash(repo.root, [RECORD_GLOB]));

    const text = await ari(repo, ["done"]);
    expect(text.exitCode).toBe(1);
    expect(text.stdout.trimEnd()).toEndWith(waitingSentence(id, "design"));

    await expectOk(repo, ["approve", id]);
    repo.write(`.ari/designs/${id}.md`, `${featureDesign()}\nOne more thought.\n`);
    const stale = await done();
    expect(stale.exitCode).toBe(1);
    expect(stale.result).toMatchObject({ attempts: 0, outcome: "waiting" });
    expect(record(repo, id)).toMatchObject({ attempts: 0, status: "active" });

    const doneEvents = journalEvents(id).filter((event) => event.type === "done");
    expect(doneEvents.length).toBeGreaterThanOrEqual(6);
    for (const event of doneEvents) {
      expect(event.detail.outcome).toBe("waiting");
      expect(typeof event.detail.tree).toBe("string");
    }

    await expectOk(repo, ["approve", id]);
    expect((await done()).result.outcome).toBe("advanced");
    repo.write("src/feature.txt", "ready\n");
    expect((await done()).result).toMatchObject({ outcome: "advanced", stage: "implement" });

    const review = await done();
    expect(review.exitCode).toBe(1);
    expect(review.result).toMatchObject({ attempts: 0, outcome: "waiting", stage: "review" });
    expect(review.result.gates.find((gate) => gate.gate === "review")).toMatchObject({ checks: [], ok: false });
    expect(await ariJson<{ action: string }>(repo, ["next"])).toMatchObject({ action: "continue", stage: "review" });

    await expectOk(repo, ["approve", id]);
    const finished = await done();
    expect(finished).toEqual({ exitCode: 0, result: expect.objectContaining({ outcome: "done", stage: "review" }) });
    expect(record(repo, id)).toMatchObject({ attempts: 0, status: "done" });
  });

  test("spends an attempt when a gate that is not a person's fails beside the approval", async () => {
    const id = await featureTask(repo, featureContract({ budget: { attempts: 2 } }), { start: true });

    const { exitCode, result } = await done();

    expect(exitCode).toBe(1);
    expect(Object.keys(result).sort()).toEqual(DONE_KEYS);
    expect(result).toMatchObject({ attempts: 1, outcome: "failed", stage: "design" });
    expect(result.gates.filter((gate) => !gate.ok).map((gate) => gate.gate)).toEqual(["artifact", "approval"]);
    expect(record(repo, id)).toMatchObject({ attempts: 1, status: "active" });
  });
});
