import { describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ari, ariJson, expectOk, startedTask } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import {
  basicFields,
  IMPORTED_SOURCE,
  LOCAL_MARK,
  listedIds,
  searchedIds,
  seedAllKinds,
  writeEntry,
} from "../helpers/memory-browser";

type Failure = { error: { _tag: string; message: string; hint: string } };

const TASK = "learn-things";
const FILTER_RULE = "--kind, --path and --tier filter only the list and --search";

const repo = perTestRepo(() =>
  seededRepo({
    "README.md": "# fixture\n",
    "docs/guide.md": "guide\n",
    "src/a/one.ts": "1\n",
    "src/app/main.ts": "m\n",
  }),
);

async function usage(args: readonly string[]): Promise<Failure["error"]> {
  const result = await ari(repo, [...args, "--json"]);
  expect(result.exitCode, `ari ${args.join(" ")}: ${result.stdout}`).toBe(2);
  const { error } = JSON.parse(result.stdout) as Failure;
  expect(error._tag).toBe("UsageError");
  return error;
}

describe("the filters of ari memory and ari memory --search", () => {
  test("--kind, --task, --path and --tier keep the matching entries and the documents' keys", async () => {
    seedAllKinds(repo, TASK);
    writeEntry(repo, { id: "scoped-b", kind: "pattern", scope: ["src/b/**"], text: "Retry the b side." });

    expect(await listedIds(repo, ["--kind", "constraint,decision"])).toEqual([
      "constraint-imported",
      "constraint-sync",
      "decision-store",
    ]);
    expect(await listedIds(repo, ["--task", TASK])).toEqual(["decision-store", "fact-new"]);
    expect(await listedIds(repo, ["--task", TASK, "--all"])).toEqual(["decision-store", "fact-archived", "fact-new"]);
    expect(await listedIds(repo, ["--task", "gone-task"])).toEqual([]);
    expect(await listedIds(repo, ["--path", "docs/guide.md"])).toEqual([
      "constraint-sync",
      "decision-store",
      "fact-new",
      "fact-old",
      "gotcha-cache",
    ]);
    expect(await listedIds(repo, ["--path", "src/{a,b}/**", "--kind", "pattern"])).toEqual([
      "pattern-retry",
      "scoped-b",
    ]);
    expect(await listedIds(repo, ["--path", "src/app/main.ts", "--kind", "constraint"])).toEqual([
      "constraint-imported",
      "constraint-sync",
    ]);
    expect(await listedIds(repo, ["--path", "docs/**", "--kind", "constraint", "--tier", "committed"])).toEqual([
      "constraint-sync",
    ]);
    expect(await listedIds(repo, ["--tier", "local"])).toEqual([]);
    expect(Object.keys(await ariJson<object>(repo, ["memory", "--kind", "fact", "--all"]))).toEqual(["entries"]);

    expect((await searchedIds(repo, ["builds", "--all"])).sort()).toEqual(["fact-archived", "fact-old"]);
    const searched = await searchedIds(repo, ["builds", "--all", "--task", TASK]);
    expect(searched).toEqual(["fact-archived"]);
    expect(await searchedIds(repo, ["cache", "--kind", "gotcha", "--path", "docs/**"])).toEqual(["gotcha-cache"]);
    const search = await ariJson<object>(repo, ["memory", "--search", "cache", "--kind", "gotcha"]);
    expect(Object.keys(search).sort()).toEqual(["matches", "query"]);
  });

  test("invalid values exit 2 with the design's messages and hints", async () => {
    const kind = await usage(["memory", "--kind", "fact,nope"]);
    expect(kind.message).toBe('Unknown kind "nope" in --kind');
    expect(kind.hint).toBe("Use one or more of fact, decision, constraint, pattern and gotcha, separated by commas.");
    const task = await usage(["memory", "--task", "Not_An_Id"]);
    expect(task.message).toBe('--task needs a task id, not "Not_An_Id"');
    expect(task.hint).toBe("Task ids are lower-case words joined by hyphens; run 'ari task'.");
    const path = await usage(["memory", "--search", "x", "--path", "/etc/**"]);
    expect(path.message).toStartWith("--path holds an invalid glob:");
    expect(path.hint).toBe("Pass paths or globs separated by commas, for example 'src/**,docs/*.md'.");
    const tier = await usage(["memory", "--tier", "shared"]);
    expect(tier.message).toBe('Unknown tier "shared" in --tier');
    expect(tier.hint).toBe("Use committed or local; leave --tier out for both.");
  });

  test("the filters apply only to the list and --search, and --import --from stays the import's", async () => {
    seedAllKinds(repo, TASK);

    for (const args of [
      ["memory", "--snapshots", "--kind", "fact"],
      ["memory", "fact-old", "--archive", "--kind", "fact"],
      ["memory", "--notes", "--kind", "fact"],
      ["memory", "--sleep", "--kind", "fact"],
      ["memory", "--import", "--kind", "fact"],
      ["memory", "fact-old", "--tier", "local"],
    ]) {
      const error = await usage(args);
      expect(error.message).toBe(FILTER_RULE);
      expect(error.hint).toBe(
        "Run 'ari memory --kind <kinds> --task <id> --path <globs>' or add them to 'ari memory --search <words>'.",
      );
    }
    expect((await usage(["memory", "fact-old", "--task", TASK])).message).toBe(
      "--task applies only to the list, --search, --snapshot and a bare --snapshots",
    );
    expect((await usage(["memory", "--from", repo.parent])).message).toBe("--from applies only with --import");

    const empty = join(repo.parent, "empty-memory");
    mkdirSync(empty);
    const imported = await ari(repo, ["memory", "--import", "--from", empty, "--json"]);
    expect(imported.exitCode, imported.stderr).toBe(0);
    expect(JSON.parse(imported.stdout)).toMatchObject({ via: "from" });
  });

  test("entries with an import source print (imported) in the list and search lines, before the local marker", async () => {
    seedAllKinds(repo, TASK);
    const task = await startedTask(repo, basicFields("Keep a local fact"));
    const local = await ariJson<{ entry: { id: string } }>(repo, ["note", "--local", "Staging answers on port 8443."]);
    const localId = local.entry.id;
    const localFile = join(repo.root, ".git", "ari", "local", "knowledge", `${localId.slice("local:".length)}.md`);
    writeFileSync(
      localFile,
      readFileSync(localFile, "utf8").replace(`sources: ["${task}"]`, `sources: ["${task}", "${IMPORTED_SOURCE}"]`),
    );

    const rules = (await expectOk(repo, ["memory", "--kind", "constraint", "--path", "src/app/main.ts"])).stdout;
    expect(rules).toContain("constraint-imported (constraint) (imported): Never publish by hand.");
    expect(rules).toContain("constraint-sync (constraint): Profiles resolve synchronously.");
    expect(rules).not.toContain("constraint-sync (constraint) (imported)");
    const search = (await expectOk(repo, ["memory", "--search", "publish"])).stdout;
    expect(search).toContain("constraint-imported (constraint) (imported): Never publish by hand.");
    const show = (await expectOk(repo, ["memory", "constraint-imported"])).stdout;
    expect(show).toStartWith("constraint-imported (constraint, active) (imported)\n");

    const list = (await expectOk(repo, ["memory", "--tier", "local"])).stdout;
    expect(list).toBe(`${localId} (fact) (imported) ${LOCAL_MARK}: Staging answers on port 8443.\n`);
    const json = await ariJson<{ entries: { id: string; sources: string[] }[] }>(repo, ["memory", "--tier", "local"]);
    expect(json.entries.map((entry) => [entry.id, entry.sources])).toEqual([[localId, [task, IMPORTED_SOURCE]]]);
  });
});
