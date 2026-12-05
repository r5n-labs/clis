import { describe, expect, test } from "bun:test";
import { listKnowledge, readConfig, readTask } from "../../src/services/store";
import { ari as spawnAri } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { activeTask, ari, ariJson, basicTask } from "./helpers";

const CONCURRENT_WRITERS = 8;

const repo = perTestRepo(() => seededRepo({ "src/app.txt": "v1\n" }));

describe("ari note", () => {
  test("adds the words as one note to the active task", async () => {
    const id = await activeTask(repo, basicTask("Add a greeting"));

    const { data, exitCode } = ariJson<{ target: string; task: string; index: number; text: string }>(
      repo,
      "note",
      "The",
      "fixture needs git",
    );

    expect(exitCode).toBe(0);
    expect(data).toMatchObject({ index: 0, target: "task", task: id, text: "The fixture needs git" });
    const notes = readTask(repo.root, id, readConfig(repo.root)).task.record.notes;
    expect(notes.map((note) => [note.text, note.promoted])).toEqual([["The fixture needs git", false]]);
  });

  test("writes a global entry with the active task as its source and brace globs kept whole", async () => {
    const id = await activeTask(repo, basicTask("Add a greeting"));

    const run = ari(
      repo,
      "note",
      "--global",
      "--kind",
      "constraint",
      "--scope",
      "src/{a,b}/**, docs/**",
      "Profile resolution stays synchronous",
    );

    expect(run.exitCode).toBe(0);
    expect(run.stdout.trim()).toBe("Added constraint profile-resolution-stays-synchronous to .ari/knowledge");
    expect(listKnowledge(repo.root)).toEqual([
      {
        created: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
        id: "profile-resolution-stays-synchronous",
        kind: "constraint",
        scope: ["src/{a,b}/**", "docs/**"],
        sources: [id],
        status: "active",
        supersededBy: null,
        supersedes: [],
        text: "Profile resolution stays synchronous",
      },
    ]);
  });

  test("names an entry after its kind when its words give no slug", () => {
    expect(ari(repo, "note", "--global", "--kind", "decision", "???").exitCode).toBe(0);
    expect(listKnowledge(repo.root).map((entry) => entry.id)).toEqual(["decision"]);
  });

  test("keeps every entry that concurrent writers add under one slug", async () => {
    const writers = Array.from({ length: CONCURRENT_WRITERS }, () =>
      spawnAri(repo, ["note", "--global", "Same words"]),
    );

    expect((await Promise.all(writers)).map((run) => [run.exitCode, run.stderr])).toEqual(writers.map(() => [0, ""]));
    expect(
      listKnowledge(repo.root)
        .map((entry) => entry.id)
        .sort(),
    ).toEqual(writers.map((_, index) => (index === 0 ? "same-words" : `same-words-${index + 1}`)));
  });

  test("rejects knowledge options without --global, unknown kinds, invalid globs and oversized entries", async () => {
    repo.write(".ari/config.json", JSON.stringify({ knowledge: { maxBytes: 100, maxEntryBytes: 10 } }));

    expect(ari(repo, "note", "--kind", "fact", "text").exitCode).toBe(2);
    expect(ari(repo, "note", "--global", "--kind", "rumour", "text").exitCode).toBe(2);
    const glob = ari(repo, "note", "--global", "--scope", "../outside", "short");
    expect(glob.exitCode).toBe(1);
    expect(glob.stderr).toContain("must not contain a .. segment");
    const long = ari(repo, "note", "--global", "far too long for the limit");
    expect(long.exitCode).toBe(1);
    expect(long.stderr).toContain("is 26 bytes, but a knowledge entry holds at most 10");
    expect(ari(repo, "note", "no active task").exitCode).toBe(1);
    expect(listKnowledge(repo.root)).toEqual([]);
  });
});
