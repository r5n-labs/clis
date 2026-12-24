import { beforeEach, describe, expect, test } from "bun:test";
import type { Exit } from "@r5n/cli-core";
import { applyProposal } from "../../src/services/sleep-apply";
import { listKnowledge } from "../../src/services/store";
import { exitFrom } from "../helpers/errors";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { clock } from "../helpers/tasks";
import {
  addEntries,
  ari,
  configure,
  doneReadingTask,
  doneTask,
  entry,
  ledgerEntry,
  ledgerIds,
  memoryTree,
  statuses,
  writeProposal,
} from "./helpers";

const NEXT_DAY = "2026-11-30T10:00:00.000Z";

const repo = perTestRepo(() => seededRepo({ "src/app.txt": "v1\n" }));

beforeEach(async () => {
  addEntries(
    repo,
    entry({ id: "used-fact", text: "Bun runs every script here." }),
    entry({ id: "quiet-fact", text: "Lefthook formats staged files." }),
    entry({ created: "2026-01-01", id: "build-a", text: "The build uses Bun 1.4." }),
    entry({ created: "2026-02-01", id: "build-b", text: "the  build uses bun 1.4." }),
  );
});

async function refused(run: () => Promise<unknown>): Promise<Exit> {
  try {
    await run();
  } catch (error) {
    return exitFrom(() => {
      throw error;
    });
  }
  throw new Error("Expected the call to fail");
}

describe("the rehearsal before an apply", () => {
  test("refuses a proposal that archives an entry a recent task used, names both, and writes nothing", async () => {
    await doneTask(repo, "Use the fact", "src/one.txt", ["used-fact"]);
    const file = writeProposal(repo, { archive: ["quiet-fact", "used-fact"] });
    const before = memoryTree(repo);

    const failure = await refused(() => applyProposal(repo.root, file, { clock }));

    expect(failure.message).toBe(
      [
        "The sleep proposal fails the rehearsal against the last 1 done task(s):",
        '  - "used-fact" would no longer be active or replaced by an active entry, but task "use-the-fact" used it',
      ].join("\n"),
    );
    expect(failure.hint).toContain("--force");
    expect(memoryTree(repo)).toEqual(before);
    expect(ledgerIds(repo)).toEqual([]);
  });

  test("accepts an entry that nothing recent used, and an entry that a merge replaces", async () => {
    await doneTask(repo, "Use the fact", "src/one.txt", ["used-fact"]);
    const merged = writeProposal(repo, {
      merges: [
        { entry: { kind: "fact", text: "Bun runs every script here, lefthook formats." }, replace: ["used-fact"] },
      ],
    });

    await applyProposal(repo.root, merged, { clock });

    expect(statuses(repo).find(([id]) => id === "used-fact")).toEqual([
      "used-fact",
      "archived",
      "bun-runs-every-script-here-lefthook",
    ]);
    const unused = writeProposal(repo, { archive: ["quiet-fact"] });
    await applyProposal(repo.root, unused, { clock });
    expect(statuses(repo).find(([id]) => id === "quiet-fact")?.[1]).toBe("archived");
  });

  test("follows an archived duplicate to its original, so retiring the original is refused", async () => {
    await doneTask(repo, "Use the copy", "src/one.txt", ["build-b"]);
    ari(repo, "memory", "--sleep");
    expect(statuses(repo).find(([id]) => id === "build-b")).toEqual(["build-b", "archived", "build-a"]);
    const file = writeProposal(repo, { archive: ["build-a"] });

    const failure = await refused(() => applyProposal(repo.root, file, { clock }));

    expect(failure.message).toContain('"build-b" would no longer be active or replaced');
  });

  test("does not blame a proposal for an entry that was already lost", async () => {
    await doneTask(repo, "Use the lost fact", "src/one.txt", ["lost-fact"]);
    const file = writeProposal(repo, { archive: ["quiet-fact"] });

    await applyProposal(repo.root, file, { clock });

    expect(statuses(repo).find(([id]) => id === "quiet-fact")?.[1]).toBe("archived");
  });

  test("looks back only knowledge.rehearsalTasks done tasks, and not at all when that is 0", async () => {
    await doneTask(repo, "Use the fact", "src/one.txt", ["used-fact"]);
    await doneReadingTask(repo, "Use nothing", "src/two.txt", () => NEXT_DAY);
    const file = writeProposal(repo, { archive: ["used-fact"] });

    configure(repo, { rehearsalTasks: 2 });
    expect((await refused(() => applyProposal(repo.root, file, { clock }))).message).toContain("last 2 done task(s)");

    configure(repo, { rehearsalTasks: 1 });
    await applyProposal(repo.root, file, { clock });
    expect(statuses(repo).find(([id]) => id === "used-fact")?.[1]).toBe("archived");
  });

  test("counts only done tasks that built a context pack, so unmeasured tasks never push a use out of the window", async () => {
    await doneTask(repo, "Use the fact", "src/one.txt", ["used-fact"]);
    await doneTask(repo, "Read nothing", "src/two.txt", [], () => NEXT_DAY);
    await doneTask(repo, "Read nothing again", "src/three.txt", [], () => NEXT_DAY);
    configure(repo, { rehearsalTasks: 1 });
    const file = writeProposal(repo, { archive: ["used-fact"] });
    const before = memoryTree(repo);

    const failure = await refused(() => applyProposal(repo.root, file, { clock }));

    expect(failure.message).toBe(
      [
        "The sleep proposal fails the rehearsal against the last 1 done task(s):",
        '  - "used-fact" would no longer be active or replaced by an active entry, but task "use-the-fact" used it',
      ].join("\n"),
    );
    expect(memoryTree(repo)).toEqual(before);
    expect(ledgerIds(repo)).toEqual([]);
  });

  test("is overridden by --force, which the ledger records", async () => {
    await doneTask(repo, "Use the fact", "src/one.txt", ["used-fact"]);
    const file = writeProposal(repo, { archive: ["used-fact"] });
    const cli = ari(repo, "memory", "--sleep", "--apply", file);
    expect(cli.exitCode).toBe(1);
    expect(cli.stderr).toContain('"used-fact" would no longer be active');
    expect(listKnowledge(repo.root).find((item) => item.id === "used-fact")?.status).toBe("active");

    const forced = ari(repo, "memory", "--sleep", "--apply", file, "--force");

    expect(forced.exitCode).toBe(0);
    const [id = ""] = ledgerIds(repo);
    expect(ledgerEntry(repo, id)).toMatchObject({ forced: true, kind: "apply" });
    expect(listKnowledge(repo.root).find((item) => item.id === "used-fact")?.status).toBe("archived");
  });

  test("a rehearsalTasks of 0 turns the rehearsal off", async () => {
    await doneTask(repo, "Use the fact", "src/one.txt", ["used-fact"]);
    configure(repo, { rehearsalTasks: 0 });

    await applyProposal(repo.root, writeProposal(repo, { archive: ["used-fact"] }), { clock });

    expect(statuses(repo).find(([id]) => id === "used-fact")?.[1]).toBe("archived");
  });
});
