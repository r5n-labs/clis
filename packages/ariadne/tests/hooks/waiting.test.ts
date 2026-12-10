import { describe, expect, test } from "bun:test";
import { type AriResult, ari, ariJson, expectOk } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { featureContract, featureDesign, featureTask } from "../helpers/run";
import { SESSION_MEMORY, SESSION_RULES } from "../helpers/session-text";

type Next = { action: string; commands: string[]; instruction: string; stage: string };
type Suggestion = { command: string; reason: string };

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

async function sessionStart(): Promise<string> {
  const result = await ari(repo, ["hook", "claude", "session-start"], {
    stdin: JSON.stringify({ cwd: repo.root, source: "startup" }),
  });
  expect(result.exitCode).toBe(0);
  return result.stdout;
}

async function stop(): Promise<AriResult> {
  return ari(repo, ["hook", "claude", "stop"], { stdin: JSON.stringify({ cwd: repo.root, stop_hook_active: false }) });
}

async function suggestions(): Promise<Suggestion[]> {
  const result = await ari(repo, ["--help", "--json"]);
  expect(result.exitCode).toBe(0);
  return (JSON.parse(result.stdout) as { suggestions: Suggestion[] }).suggestions;
}

function section(text: string, heading: string): string[] {
  const lines = text.split("\n");
  const start = lines.indexOf(heading);
  if (start === -1) return [];
  const end = lines.findIndex((line, index) => index > start && !line.startsWith("- "));
  return lines.slice(start, end === -1 ? undefined : end);
}

function lineStarting(text: string, prefix: string): string[] {
  return text.split("\n").filter((line) => line.startsWith(prefix));
}

async function waitingTask(): Promise<{ id: string; activeText: string }> {
  const id = await featureTask(repo, featureContract(), { start: true });
  repo.write(`.ari/designs/${id}.md`, featureDesign());
  const activeText = await sessionStart();
  const done = await ari(repo, ["done", "--json"]);
  expect(JSON.parse(done.stdout).outcome).toBe("waiting");
  return { activeText, id };
}

function instruction(id: string): string {
  return `Stage design of ${id} waits for a person: ask a person to run 'ari approve ${id}'.`;
}

describe("a task that waits for a person at its design stage", () => {
  test("ari next, session start, the suggestions and the stop hook say so", async () => {
    const { activeText, id } = await waitingTask();
    expect(lineStarting(activeText, "Run:")).toHaveLength(1);

    expect(await ariJson<Next>(repo, ["next"])).toMatchObject({
      action: "wait",
      commands: [],
      instruction: instruction(id),
      stage: "design",
    });

    const text = await sessionStart();
    expect(lineStarting(text, "Next:")).toEqual([`Next: ${instruction(id)}`]);
    expect(lineStarting(text, "Wait:")).toEqual([`Wait: ask a person to run 'ari approve ${id}' for stage design.`]);
    expect(lineStarting(text, "Run:")).toEqual([]);
    expect(section(text, "Rules:")).toEqual(SESSION_RULES);
    expect(section(activeText, "Rules:")).toEqual(SESSION_RULES);
    expect(section(text, "Memory:")).toEqual(SESSION_MEMORY);
    expect(section(activeText, "Memory:")).toEqual(SESSION_MEMORY);

    const expected = { command: `ari approve ${id}`, reason: `a person approves stage design of ${id}` };
    expect(await suggestions()).toContainEqual(expected);
    expect(await suggestions()).toEqual(await suggestions());

    expect((await stop()).stdout).toBe("");
    repo.write(`.ari/designs/${id}.md`, `${featureDesign()}\nAnother thought.\n`);
    expect(JSON.parse((await stop()).stdout)).toMatchObject({ decision: "block" });
    expect((await stop()).stdout).toBe("");
  });

  test("continues after an approval", async () => {
    const { id } = await waitingTask();

    await expectOk(repo, ["approve", id]);

    expect((await ariJson<Next>(repo, ["next"])).action).toBe("continue");
    expect(lineStarting(await sessionStart(), "Run:")).toHaveLength(1);
  });

  test("continues after a note", async () => {
    await waitingTask();

    await expectOk(repo, ["note", "Split the parser section"]);

    expect((await ariJson<Next>(repo, ["next"])).action).toBe("continue");
    const text = await sessionStart();
    expect(lineStarting(text, "Run:")).toHaveLength(1);
    expect(lineStarting(text, "Wait:")).toEqual([]);
  });
});
