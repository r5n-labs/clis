import { describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ariJson, expectOk, startedTask } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { basicFields, LOCAL_MARK, listedIds, stateFiles, stdoutOf } from "../helpers/memory-browser";
import { inTerminalSteps, notes, prompts, type Step, type StepSession, values } from "../helpers/terminal";

type Noted = { entry: { id: string } };

const MEMORY = "Memory";
const ENTRIES = "Knowledge entries";
const FILTER = "Filter knowledge";
const TIER = "Tier to show";
const LOCAL_TEXT = "The staging gateway answers on port 8443.";
const COMMITTED_TEXT = "Builds run on the shared runners.";

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n", "src/app.txt": "v1\n" }));

function step(kind: Step["kind"], message: string, answer: Step["answer"]): Step {
  return { answer, kind, message };
}

async function seeded(): Promise<{ task: string; local: string; committed: string }> {
  const task = await startedTask(repo, basicFields("Keep private facts"));
  const committed = (await ariJson<Noted>(repo, ["note", "--global", COMMITTED_TEXT])).entry.id;
  const local = (await ariJson<Noted>(repo, ["note", "--local", LOCAL_TEXT])).entry.id;
  await repo.commitAll("knowledge");
  return { committed, local, task };
}

function successes(session: StepSession): string[] {
  return session.events.flatMap((event) => (event.type === "log" && event.level === "success" ? [event.text] : []));
}

function localFile(id: string): string {
  return join(repo.root, ".git", "ari", "local", "knowledge", `${id.slice("local:".length)}.md`);
}

function tierSteps(answer: string): Step[] {
  return [
    step("select", ENTRIES, "filter"),
    step("select", FILTER, "tier"),
    step("select", TIER, answer),
    step("select", FILTER, "back"),
  ];
}

describe("local entries in ari memory --browse", () => {
  test("are counted, marked, filtered by tier, found by search and listed under their task", async () => {
    const { committed, local, task } = await seeded();

    const session = await inTerminalSteps(
      repo,
      ["memory", "--browse"],
      [
        step("select", MEMORY, "knowledge"),
        ...tierSteps("committed"),
        ...tierSteps("local"),
        ...tierSteps("both"),
        step("select", ENTRIES, "back"),
        step("select", MEMORY, "search"),
        step("text", "Search knowledge for", "staging gateway"),
        step("select", 'Matches for "staging gateway"', `entry:${local}`),
        step("select", `Entry ${local}`, "back"),
        step("select", 'Matches for "staging gateway"', "back"),
        step("select", MEMORY, "exit"),
      ],
    );

    expect(prompts(session, MEMORY)[0]?.options[0]?.hint).toContain("1 local");
    const lists = prompts(session, ENTRIES);
    const both = lists[0]?.options ?? [];
    expect(both.find((option) => option.value === `entry:${local}`)?.hint).toContain(LOCAL_MARK.slice(1, -1));
    expect(both.find((option) => option.value === `entry:${committed}`)?.hint).not.toContain("local");
    const ids = (index: number): string[] =>
      values(lists[index])
        .filter((value) => value.startsWith("entry:"))
        .map((value) => value.slice("entry:".length))
        .sort();
    expect(ids(1)).toEqual((await listedIds(repo, ["--tier", "committed"])).sort());
    expect(ids(2)).toEqual((await listedIds(repo, ["--tier", "local"])).sort());
    expect(ids(3)).toEqual((await listedIds(repo, [])).sort());
    expect(ids(2)).toEqual([local]);
    expect(values(prompts(session, 'Matches for "staging gateway"')[0])).toContain(`entry:${local}`);
    expect(notes(session)[0]?.text).toBe(await stdoutOf(repo, ["memory", local]));

    const text = await stdoutOf(repo, ["memory", "--notes", task]);
    const lines = text.split("\n");
    expect(lines).toContain(`  fact ${local} ${LOCAL_MARK}: ${LOCAL_TEXT}`);
    expect(lines.filter((line) => line.includes(committed))).toEqual([`  fact ${committed}: ${COMMITTED_TEXT}`]);

    expect(await repo.git("status", "--porcelain", "--", ".ari")).toBe("");
    for (const content of Object.values(stateFiles(repo, ".ari"))) {
      expect(content).not.toContain(local);
      expect(content).not.toContain(LOCAL_TEXT);
    }
  });

  test("archives and unarchives a local entry exactly as the command does", async () => {
    const { local } = await seeded();
    const original = readFileSync(localFile(local), "utf8");
    const archive = [
      step("select", MEMORY, "knowledge"),
      step("select", ENTRIES, `entry:${local}`),
      step("select", `Entry ${local}`, "archive"),
      step("select", `Entry ${local}`, "back"),
      step("select", ENTRIES, "back"),
      step("select", MEMORY, "exit"),
    ];

    const archived = await inTerminalSteps(repo, ["memory", "--browse"], archive);
    expect(values(prompts(archived, `Entry ${local}`)[0])).toContain("archive");
    const browsedArchive = readFileSync(localFile(local), "utf8");
    writeFileSync(localFile(local), original);
    const archivedText = (await expectOk(repo, ["memory", local, "--archive"])).stdout;
    expect(browsedArchive).toBe(readFileSync(localFile(local), "utf8"));
    expect(archivedText).toBe(`Archived fact ${local} ${LOCAL_MARK}\n`);
    expect(successes(archived)).toEqual([archivedText.trimEnd()]);

    const unarchived = await inTerminalSteps(
      repo,
      ["memory", "--browse"],
      [
        step("select", MEMORY, "knowledge"),
        step("select", ENTRIES, "filter"),
        step("select", FILTER, "status"),
        step("select", "Entries to show", "all"),
        step("select", FILTER, "back"),
        step("select", ENTRIES, `entry:${local}`),
        step("select", `Entry ${local}`, "unarchive"),
        ...archive.slice(3),
      ],
    );
    expect(values(prompts(unarchived, `Entry ${local}`)[0])).toContain("unarchive");
    const browsedRestore = readFileSync(localFile(local), "utf8");
    writeFileSync(localFile(local), browsedArchive);
    const restoredText = (await expectOk(repo, ["memory", local, "--unarchive"])).stdout;
    expect(browsedRestore).toBe(readFileSync(localFile(local), "utf8"));
    expect(restoredText).toBe(`Restored fact ${local} ${LOCAL_MARK}\n`);
    expect(successes(unarchived)).toEqual([restoredText.trimEnd()]);
    expect(browsedRestore).toBe(original);
    expect(await repo.git("status", "--porcelain", "--", ".ari")).toBe("");
  });
});
