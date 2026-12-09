import { beforeEach, describe, expect, test } from "bun:test";
import type { KnowledgeEntry } from "../../src/domain/types";
import type { KnowledgeListing, KnowledgeSearch, KnowledgeView } from "../../src/services/knowledge";
import { listKnowledge } from "../../src/services/store";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { activeTask, addEntries, ari, ariJson, basicTask, entry, finishActive } from "./helpers";

const repo = perTestRepo(() => seededRepo({ "src/app.txt": "v1\n" }));

beforeEach(async () => {
  addEntries(
    repo,
    entry({ id: "profile-rule", kind: "constraint", text: "Profile resolution stays synchronous." }),
    entry({ id: "runner-fact", text: "The runners are macOS machines." }),
    entry({ id: "old-fact", status: "archived", text: "Profiles were resolved lazily." }),
  );
});

function ids(entries: readonly KnowledgeEntry[]): string[] {
  return entries.map((item) => item.id);
}

describe("ari memory for knowledge entries", () => {
  test("lists active entries, or every entry with --all", () => {
    expect(ids(ariJson<KnowledgeListing>(repo, "memory").data.entries)).toEqual(["profile-rule", "runner-fact"]);
    expect(ids(ariJson<KnowledgeListing>(repo, "memory", "--all").data.entries)).toEqual([
      "old-fact",
      "profile-rule",
      "runner-fact",
    ]);
  });

  test("searches by relevance and leaves out entries that share no word", () => {
    const active = ariJson<KnowledgeSearch>(repo, "memory", "--search", "profile", "resolution").data;
    expect(active.matches.map((match) => match.entry.id)).toEqual(["profile-rule"]);

    const all = ariJson<KnowledgeSearch>(repo, "memory", "--search", "--all", "profiles").data;
    expect(all.matches.map((match) => match.entry.id)).toEqual(["old-fact"]);
  });

  test("shows how many done tasks used an entry", async () => {
    await activeTask(repo, basicTask("Use the rule"));
    expect(ari(repo, "context").exitCode).toBe(0);
    repo.write("src/done.txt", "done\n");
    await finishActive(repo);

    const { data } = ariJson<KnowledgeView>(repo, "memory", "profile-rule");

    expect(data.uses).toBe(1);
    expect(data.entry.text).toBe("Profile resolution stays synchronous.");
    expect(ari(repo, "memory", "missing").exitCode).toBe(1);
  });

  test("archives facts directly but constraints only with --force", () => {
    const refused = ari(repo, "memory", "profile-rule", "--archive");
    expect(refused.exitCode).toBe(1);
    expect(refused.stderr).toContain("ari memory profile-rule --archive --force");

    expect(ari(repo, "memory", "runner-fact", "--archive").exitCode).toBe(0);
    expect(ari(repo, "memory", "profile-rule", "--archive", "--force").exitCode).toBe(0);
    expect(ari(repo, "memory", "old-fact", "--archive").exitCode).toBe(1);
    expect(listKnowledge(repo.root).map((item) => [item.id, item.status])).toEqual([
      ["old-fact", "archived"],
      ["profile-rule", "archived"],
      ["runner-fact", "archived"],
    ]);
  });
});
