import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { parseEntry, serialiseEntry } from "../../src/domain/knowledge";
import type { KnowledgeEntry } from "../../src/domain/types";
import { archived } from "../../src/services/knowledge";
import { type AriOptions, ari, ariJson } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { addEntries, entry, ledgerIds, snapshotTree } from "./helpers";

type Failure = { error: { _tag: string; message: string; hint: string; exitCode: number; causes: unknown[] } };

const OLD = "bun-reads-the-config";
const NEW = "bun-resolves-the-preload";
const LOCAL_ID = "local:0123456789ab";
const ARCHIVE_FORM = "Run 'ari memory <id> --archive [--force] [--superseded-by <id>]'";
const APPLIES_ONLY = "--superseded-by applies only with --archive";
const RUN = { env: { ARI_RUN: "run-1" } };
const IN_RUN_HINT =
  "Leave the old entry active and record the correction with 'ari note --global', naming it; outside the run, link them with 'ari memory <old> --archive --superseded-by <new>'";

const repo = perTestRepo(() => seededRepo({ "src/app.txt": "v1\n" }));

function knowledgeFile(id: string): string {
  return `.ari/knowledge/${id}.md`;
}

function knowledgeTree(): Record<string, string> {
  return snapshotTree(join(repo.root, ".ari", "knowledge"));
}

function seed(kind: KnowledgeEntry["kind"] = "gotcha"): KnowledgeEntry {
  const old = entry({ id: OLD, kind, text: "Bun reads the config of its working directory." });
  addEntries(repo, old, entry({ id: NEW, kind: "gotcha", text: "Bun resolves a relative preload elsewhere." }));
  return old;
}

function link(...rest: string[]): string[] {
  return ["memory", OLD, "--archive", "--superseded-by", NEW, ...rest];
}

async function failure(args: readonly string[], exitCode: number, options?: AriOptions): Promise<Failure["error"]> {
  const before = knowledgeTree();
  const result = await ari(repo, [...args, "--json"], options);
  expect(result.exitCode, `ari ${args.join(" ")}: ${result.stderr}`).toBe(exitCode);
  expect(knowledgeTree()).toEqual(before);
  expect(ledgerIds(repo)).toEqual([]);
  return (JSON.parse(result.stdout) as Failure).error;
}

describe("ari memory <old> --archive --superseded-by <new>", () => {
  test("archives the old entry with its successor, leaves the successor and the ledger alone, and --unarchive undoes it", async () => {
    const old = seed();
    const oldBytes = repo.read(knowledgeFile(OLD));
    const newBytes = repo.read(knowledgeFile(NEW));

    const result = await ari(repo, link());

    expect(result.exitCode, result.stderr).toBe(0);
    expect(result.stdout.trim()).toBe(`Archived gotcha ${OLD}, superseded by ${NEW}`);
    expect(repo.read(knowledgeFile(OLD))).toBe(serialiseEntry(archived(old, NEW)));
    expect(repo.read(knowledgeFile(NEW))).toBe(newBytes);
    expect(ledgerIds(repo)).toEqual([]);
    expect((await ari(repo, ["memory", OLD])).stdout).toContain(`Superseded by: ${NEW}`);
    const listed = await ariJson<{ entries: KnowledgeEntry[] }>(repo, ["memory"]);
    expect(listed.entries.map((item) => item.id)).toEqual([NEW]);

    const restored = await ari(repo, ["memory", OLD, "--unarchive"]);

    expect(restored.exitCode, restored.stderr).toBe(0);
    expect(repo.read(knowledgeFile(OLD))).toBe(oldBytes);
    expect(repo.read(knowledgeFile(NEW))).toBe(newBytes);
  });

  test("prints the archived entry as JSON, and a constraint needs --force with the link kept in the hint", async () => {
    const old = seed("constraint");

    expect(await failure(link(), 1)).toMatchObject({
      hint: `Run 'ari memory ${OLD} --archive --force --superseded-by ${NEW}' if it no longer holds`,
      message: `Knowledge entry "${OLD}" is a constraint; constraint entries are archived only on purpose`,
    });
    expect(await ariJson<KnowledgeEntry>(repo, link("--force"))).toEqual(archived(old, NEW));
    expect(parseEntry(OLD, repo.read(knowledgeFile(OLD)))).toEqual(archived(old, NEW));
  });

  test("refuses an unknown, archived or instruction-named successor and an archived old entry, and writes nothing", async () => {
    seed();
    addEntries(
      repo,
      entry({ id: "replaced", status: "archived", supersededBy: "replacement", text: "Bun ignores the preload." }),
      entry({ id: "replacement", text: "Bun runs the preload of the working directory." }),
      entry({ id: "retired", status: "archived", text: "Bun has no preload." }),
      entry({ id: "claude", text: "Claude reviews every change." }),
      entry({ id: "gone", status: "archived", text: "Bun reads no config at all." }),
    );

    expect(await failure(["memory", OLD, "--archive", "--superseded-by", "missing"], 1)).toMatchObject({
      hint: "Run 'ari memory --all' to see every entry",
      message: 'Knowledge entry "missing" does not exist',
    });
    expect(await failure(["memory", OLD, "--archive", "--superseded-by", "replaced"], 1)).toMatchObject({
      _tag: "KnowledgeArchived",
      hint: 'It is superseded by "replacement"; pass --superseded-by replacement to link the entry that holds now',
      message: `Knowledge entry "replaced" is archived, so it cannot supersede "${OLD}"`,
    });
    expect(await failure(["memory", OLD, "--archive", "--superseded-by", "retired"], 1)).toMatchObject({
      _tag: "KnowledgeArchived",
      hint: `Run 'ari memory retired --unarchive' first, or archive "${OLD}" without --superseded-by`,
      message: `Knowledge entry "retired" is archived, so it cannot supersede "${OLD}"`,
    });
    expect((await failure(["memory", OLD, "--archive", "--superseded-by", "claude"], 1))._tag).toBe(
      "KnowledgeInstructionName",
    );
    expect(await failure(["memory", OLD, "--archive", "--superseded-by", "gemini"], 1)).toMatchObject({
      hint: "Run 'ari memory --all' to see every entry",
      message: 'Knowledge entry "gemini" does not exist',
    });
    expect(await failure(["memory", "gone", "--archive", "--superseded-by", NEW], 1)).toMatchObject({
      _tag: "KnowledgeArchived",
      hint: "Run 'ari memory gone --unarchive' first, then archive it with --superseded-by",
      message: 'Knowledge entry "gone" is already archived',
    });
  });

  test("an archived successor whose chain leads back to the entry it would archive falls back to the unarchive hint", async () => {
    seed();
    addEntries(repo, entry({ id: "earlier", status: "archived", supersededBy: OLD, text: "Bun reads no preload." }));

    expect(await failure(["memory", OLD, "--archive", "--superseded-by", "earlier"], 1)).toMatchObject({
      _tag: "KnowledgeArchived",
      hint: `Run 'ari memory earlier --unarchive' first, or archive "${OLD}" without --superseded-by`,
      message: `Knowledge entry "earlier" is archived, so it cannot supersede "${OLD}"`,
    });
  });

  test.each([
    [
      "its own id",
      ["memory", OLD, "--archive", "--superseded-by", OLD],
      "--superseded-by names the entry that it archives",
    ],
    [
      "a local entry to archive",
      ["memory", LOCAL_ID, "--archive", "--superseded-by", NEW],
      `--superseded-by links committed entries only, but "${LOCAL_ID}" is a local entry`,
    ],
    [
      "a local successor",
      ["memory", OLD, "--archive", "--superseded-by", LOCAL_ID],
      `--superseded-by links committed entries only, but "${LOCAL_ID}" is a local entry`,
    ],
    ["the list", ["memory", "--superseded-by", NEW], APPLIES_ONLY],
    ["an entry to show", ["memory", OLD, "--superseded-by", NEW], APPLIES_ONLY],
    ["--unarchive", ["memory", OLD, "--unarchive", "--superseded-by", NEW], APPLIES_ONLY],
    ["--sleep", ["memory", "--sleep", "--superseded-by", NEW], APPLIES_ONLY],
    ["--import", ["memory", "--import", "--superseded-by", NEW], APPLIES_ONLY],
  ])("with %s exits 2 and writes nothing", async (_name, args, message) => {
    seed();

    expect(await failure(args, 2)).toEqual({
      _tag: "UsageError",
      causes: [],
      exitCode: 2,
      hint: ARCHIVE_FORM,
      message,
    });
  });

  test("an empty value and --browse are usage errors of their own", async () => {
    seed();
    const before = knowledgeTree();

    expect(await failure(["memory", OLD, "--archive", "--superseded-by", ""], 2)).toMatchObject({
      _tag: "UsageError",
      hint: "Leave --superseded-by out, or give it a value",
      message: "--superseded-by must not be empty",
    });
    const browse = await ari(repo, ["memory", "--browse", "--superseded-by", NEW]);
    expect(browse.exitCode).toBe(2);
    expect(browse.stderr).toContain("ari memory --browse takes no operand or other option");
    expect(browse.stderr).toContain(
      "Open it with 'ari memory --browse' and filter inside it, or pass the filters to 'ari memory' without --browse.",
    );
    expect(knowledgeTree()).toEqual(before);
  });

  test("refuses inside an unattended run, while a plain --archive still archives there", async () => {
    seed();

    expect(await failure(link(), 1, RUN)).toMatchObject({
      _tag: "InsideRun",
      hint: IN_RUN_HINT,
      message: "'ari memory --archive --superseded-by' refuses to run inside an unattended 'ari run' (ARI_RUN is set)",
    });
    const plain = await ari(repo, ["memory", OLD, "--archive"], RUN);
    expect(plain.exitCode, plain.stderr).toBe(0);
    expect(parseEntry(OLD, repo.read(knowledgeFile(OLD)))).toMatchObject({ status: "archived", supersededBy: null });
  });
});
