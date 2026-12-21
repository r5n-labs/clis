import { describe, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { sha256Hex } from "../../src/domain/hash";
import { parseEntry, serialiseEntry } from "../../src/domain/knowledge";
import type { KnowledgeEntry } from "../../src/domain/types";
import { archived } from "../../src/services/knowledge";
import { type AriOptions, ari, ariJson } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import {
  activeTask,
  addEntries,
  basicTask,
  configure,
  doneTask,
  entry,
  ledgerEntry,
  ledgerIds,
  snapshotTree,
  writeProposal,
} from "./helpers";

type Failure = { error: { _tag: string; message: string; hint: string; exitCode: number; causes: unknown[] } };
type Superseded = {
  target: string;
  entry: KnowledgeEntry;
  superseded: { id: string; supersededBy: string }[];
  ledger: string;
  warnings?: string[];
};

const OLD = "builds-use-npm";
const OLD_TEXT = "Builds use npm.";
const NEW = "builds-use-bun-not-npm";
const NEW_TEXT = "Builds use Bun, not npm.";
const LOCAL_ID = "local:0123456789ab";
const RUN = { env: { ARI_RUN: "run-1" } };
const IN_RUN_HINT =
  "Leave the old entry active and record the correction with 'ari note --global', naming it; outside the run, link them with 'ari memory <old> --archive --superseded-by <new>'";
const NOT_AN_ENTRY = "not a knowledge entry\n";
const ISO_DATE_LENGTH = 10;
const GITHUB_TOKEN = ["gh", "p_", "A".repeat(36)].join("");
const PRIVATE = "The staging database answers on db7.corp.internal port 6432";

const repo = perTestRepo(() => seededRepo({ "src/app.txt": "v1\n" }));

function knowledgeFile(id: string): string {
  return `.ari/knowledge/${id}.md`;
}

function knowledgeTree(): Record<string, string> {
  return snapshotTree(join(repo.root, ".ari", "knowledge"));
}

function missingFile(): string {
  return join(repo.parent, "missing-correction.md");
}

async function failure(args: readonly string[], exitCode: number, options?: AriOptions): Promise<Failure["error"]> {
  const result = await ari(repo, [...args, "--json"], options);
  expect(result.exitCode, `ari ${args.join(" ")}: ${result.stderr}`).toBe(exitCode);
  return (JSON.parse(result.stdout) as Failure).error;
}

async function refused(args: readonly string[], options?: AriOptions): Promise<Failure["error"]> {
  const before = knowledgeTree();
  const error = await failure(args, 1, options);
  expect(knowledgeTree()).toEqual(before);
  expect(ledgerIds(repo)).toEqual([]);
  return error;
}

function supersede(id: string, ...rest: string[]): string[] {
  return ["note", "--global", "--supersedes", id, ...rest];
}

describe("ari note --global --supersedes", () => {
  test("writes the new entry and archives the old one in one command, inheriting the old kind and scope", async () => {
    const old = entry({
      created: "2026-11-01",
      id: OLD,
      kind: "constraint",
      scope: ["src/**"],
      sources: ["earlier-task"],
      text: OLD_TEXT,
    });
    addEntries(repo, old);
    const task = await activeTask(repo, basicTask("Fix the build notes"));

    const result = await ariJson<Superseded>(repo, supersede(OLD, "--force", NEW_TEXT));

    const at = String(ledgerEntry(repo, result.ledger).at);
    const created: KnowledgeEntry = {
      created: at.slice(0, ISO_DATE_LENGTH),
      id: NEW,
      kind: "constraint",
      scope: ["src/**"],
      sources: [task],
      status: "active",
      supersededBy: null,
      supersedes: [OLD],
      text: NEW_TEXT,
    };
    expect(result).toEqual({
      entry: created,
      ledger: result.ledger,
      superseded: [{ id: OLD, supersededBy: NEW }],
      target: "knowledge",
    });
    expect(repo.read(knowledgeFile(NEW))).toBe(serialiseEntry(created));
    expect(repo.read(knowledgeFile(OLD))).toBe(serialiseEntry(archived(old, NEW)));
  });

  test("--kind and --scope replace the inherited values, no active task leaves no source, and the text names the undo", async () => {
    addEntries(
      repo,
      entry({
        id: OLD,
        kind: "gotcha",
        scope: ["src/**"],
        sources: [`claude-memory:${"a".repeat(64)}`],
        text: OLD_TEXT,
      }),
    );

    const result = await ari(repo, supersede(OLD, "--kind", "pattern", "--scope", "docs/**,src/app.txt", NEW_TEXT));

    expect(result.exitCode, result.stderr).toBe(0);
    const [ledger = ""] = ledgerIds(repo);
    expect(result.stdout.trim()).toBe(
      `Added pattern ${NEW} to .ari/knowledge; it supersedes ${OLD}, now archived. Undo both with 'ari memory --sleep --undo ${ledger}'`,
    );
    expect(parseEntry(NEW, repo.read(knowledgeFile(NEW)))).toMatchObject({
      kind: "pattern",
      scope: ["docs/**", "src/app.txt"],
      sources: [],
      supersedes: [OLD],
    });
    expect(ledgerEntry(repo, ledger).forced).toBe(false);
    expect(parseEntry(OLD, repo.read(knowledgeFile(OLD)))).toMatchObject({ kind: "gotcha", status: "archived" });
  });

  test("takes its text from --file or --stdin as a plain note does", async () => {
    addEntries(
      repo,
      entry({ id: OLD, text: OLD_TEXT }),
      entry({ id: "runners-are-linux", text: "The runners are Linux machines." }),
    );
    const file = join(repo.parent, "correction.md");
    writeFileSync(file, `${NEW_TEXT}\n`);

    const fromFile = await ariJson<Superseded>(repo, supersede(OLD, "--file", file));
    const fromStdin = await ariJson<Superseded>(repo, supersede("runners-are-linux", "--stdin"), {
      stdin: "The runners are macOS machines.\n",
    });

    expect(fromFile.entry).toMatchObject({ id: NEW, supersedes: [OLD], text: NEW_TEXT });
    expect(fromStdin.entry).toMatchObject({
      supersedes: ["runners-are-linux"],
      text: "The runners are macOS machines.",
    });
    expect(fromStdin.superseded).toEqual([{ id: "runners-are-linux", supersededBy: fromStdin.entry.id }]);
  });

  test("takes the old entry out of the list, the search and the context pack, and the views link both entries", async () => {
    addEntries(repo, entry({ id: OLD, text: OLD_TEXT }));
    await activeTask(repo, basicTask("Fix the build notes for npm and Bun"));

    const { entry: created } = await ariJson<Superseded>(repo, supersede(OLD, NEW_TEXT));

    const listed = await ariJson<{ entries: KnowledgeEntry[] }>(repo, ["memory"]);
    expect(listed.entries.map((item) => item.id)).toEqual([created.id]);
    const found = await ariJson<{ matches: { entry: { id: string } }[] }>(repo, [
      "memory",
      "--search",
      "builds",
      "npm",
    ]);
    expect(found.matches.map((match) => match.entry.id)).toEqual([created.id]);
    const pack = await ariJson<{ knowledge: string[] }>(repo, ["context"]);
    expect(pack.knowledge).toEqual([created.id]);
    const all = await ariJson<{ entries: KnowledgeEntry[] }>(repo, ["memory", "--all"]);
    expect(all.entries.find((item) => item.id === OLD)).toMatchObject({ status: "archived", supersededBy: created.id });
    expect((await ari(repo, ["memory", OLD])).stdout).toContain(`Superseded by: ${created.id}`);
    expect((await ari(repo, ["memory", created.id])).stdout).toContain(`Supersedes: ${OLD}`);
  });

  test("credits the old entry's uses to the new one, so a proposal that archives the new entry fails the rehearsal", async () => {
    addEntries(repo, entry({ id: OLD, text: OLD_TEXT }));
    const task = await doneTask(repo, "Use the old entry", "src/done.txt", [OLD]);
    const { entry: created } = await ariJson<Superseded>(repo, supersede(OLD, NEW_TEXT));
    const proposal = writeProposal(repo, { archive: [created.id] });
    const before = knowledgeTree();

    const result = await ari(repo, ["memory", "--sleep", "--apply", proposal]);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain(
      `"${OLD}" would no longer be active or replaced by an active entry, but task "${task}" used it`,
    );
    expect(knowledgeTree()).toEqual(before);
  });
});

describe("a refused ari note --global --supersedes", () => {
  test("names an unknown, an instruction-named or a protected entry and writes nothing", async () => {
    addEntries(
      repo,
      entry({ id: "claude", text: "Claude reviews the change." }),
      entry({ id: "release-rule", kind: "constraint", text: "Releases go through the workflow." }),
      entry({ id: "store-decision", kind: "decision", text: "Memory stays in plain files." }),
    );
    repo.write(knowledgeFile("agents"), "# Agents\n");

    expect(await refused(supersede("missing", NEW_TEXT))).toMatchObject({
      hint: "Run 'ari memory --all' to see every entry",
      message: 'Knowledge entry "missing" does not exist',
    });
    expect((await refused(supersede("claude", NEW_TEXT)))._tag).toBe("KnowledgeInstructionName");
    expect((await refused(supersede("agents", NEW_TEXT)))._tag).toBe("KnowledgeInstructionName");
    expect(await refused(supersede("gemini", NEW_TEXT))).toMatchObject({
      hint: "Run 'ari memory --all' to see every entry",
      message: 'Knowledge entry "gemini" does not exist',
    });
    const protectedEntries: [string, string][] = [
      ["release-rule", "constraint"],
      ["store-decision", "decision"],
    ];
    for (const [id, kind] of protectedEntries) {
      expect(await refused(supersede(id, NEW_TEXT))).toMatchObject({
        _tag: "KnowledgeProtected",
        hint: `Add --force to the same 'ari note --global --supersedes ${id}' command if the new entry replaces it on purpose`,
        message: `Knowledge entry "${id}" is a ${kind}; ${kind} entries are superseded only on purpose`,
      });
    }
  });

  test("an archived entry names the active entry that its supersededBy chain reaches, else the unarchive", async () => {
    addEntries(
      repo,
      entry({ id: "first", status: "archived", supersededBy: "second", text: "Builds use make." }),
      entry({ id: "second", status: "archived", supersededBy: "third", text: "Builds use npm." }),
      entry({ id: "third", text: "Builds use Bun." }),
      entry({ id: "lone", status: "archived", text: "Builds use rake." }),
      entry({ id: "dangling", status: "archived", supersededBy: "garbled", text: "Builds use ant." }),
    );
    repo.write(knowledgeFile("garbled"), NOT_AN_ENTRY);

    expect(await refused(supersede("first", NEW_TEXT))).toMatchObject({
      _tag: "KnowledgeArchived",
      hint: 'It is superseded by "third"; pass --supersedes third to correct the entry that holds now',
      message: 'Knowledge entry "first" is already archived',
    });
    for (const id of ["lone", "dangling"]) {
      expect(await refused(supersede(id, NEW_TEXT))).toMatchObject({
        _tag: "KnowledgeArchived",
        hint: `Run 'ari memory ${id} --unarchive' first, or write a plain 'ari note --global' entry`,
        message: `Knowledge entry "${id}" is already archived`,
      });
    }
  });

  test("counts the budget net of the old entry, so a same-size replacement at the cap passes and a larger one does not", async () => {
    const rule = "Releases go through the release workflow only.";
    const other = "Tags are signed.";
    const larger = rule.replace("only.", "alone.");
    const maxBytes = Buffer.byteLength(rule) + Buffer.byteLength(other);
    configure(repo, { maxBytes, maxEntryBytes: Buffer.byteLength(larger) });
    addEntries(
      repo,
      entry({ id: "release-rule", kind: "constraint", text: rule }),
      entry({ id: "signed-tags", kind: "decision", text: other }),
      entry({ id: "release-fact", text: "Releases take ten minutes." }),
    );

    expect(await refused(supersede("release-rule", "--force", larger))).toMatchObject({
      _tag: "KnowledgeOverBudget",
      message: `Constraints and decisions would hold ${maxBytes + 1} bytes of active text, over knowledge.maxBytes (${maxBytes})`,
    });
    const same = rule.replace("only", "ONLY");
    expect((await ariJson<Superseded>(repo, supersede("release-rule", "--force", same))).entry.kind).toBe("constraint");
    const ledgers = ledgerIds(repo);
    const before = knowledgeTree();
    expect(
      (await failure(supersede("release-fact", "--kind", "constraint", "Releases take five minutes."), 1))._tag,
    ).toBe("KnowledgeOverBudget");
    expect(knowledgeTree()).toEqual(before);
    expect(ledgerIds(repo)).toEqual(ledgers);
  });

  test("refuses a text or scope with private data or a copy of local knowledge, as a plain --global note does", async () => {
    addEntries(repo, entry({ id: OLD, text: OLD_TEXT }));
    expect((await ari(repo, ["note", "--local", PRIVATE])).exitCode).toBe(0);

    expect((await refused(supersede(OLD, PRIVATE)))._tag).toBe("LocalCopyRefused");
    expect((await refused(supersede(OLD, `CI uses token=${GITHUB_TOKEN}`)))._tag).toBe("PrivateDataRefused");
    expect((await refused(supersede(OLD, "--scope", "deploy/build-7.corp.internal/**", NEW_TEXT)))._tag).toBe(
      "PrivateDataRefused",
    );
  });

  test("an inherited scope that the written-glob rule refuses names the inheritance and --scope", async () => {
    addEntries(repo, entry({ id: OLD, scope: ["src/\tapp/**"], text: OLD_TEXT }));

    expect(await refused(supersede(OLD, NEW_TEXT))).toMatchObject({
      hint: `The scope is inherited from "${OLD}"; pass --scope to replace it`,
      message: "Invalid note: note.scope[0] holds a line break or control character",
    });
    expect((await ariJson<Superseded>(repo, supersede(OLD, "--scope", "src/**", NEW_TEXT))).entry.scope).toEqual([
      "src/**",
    ]);
  });
});

describe("the usage of ari note --supersedes", () => {
  test.each([
    [
      "--supersedes without a tier",
      ["note", "--supersedes", OLD],
      "--supersedes applies only with --global",
      "Add --global to correct a committed knowledge entry; archive a local entry with 'ari memory <id> --archive'",
    ],
    [
      "--supersedes with --local",
      ["note", "--local", "--supersedes", OLD],
      "--supersedes applies only with --global",
      "Add --global to correct a committed knowledge entry; archive a local entry with 'ari memory <id> --archive'",
    ],
    [
      "--force without --supersedes",
      ["note", "--global", "--force"],
      "--force applies only with --supersedes",
      "Add --supersedes <id> to replace a constraint or decision on purpose, or drop --force",
    ],
    [
      "an empty --supersedes",
      supersede(" "),
      "--supersedes must not be empty",
      "Leave --supersedes out, or give it a value",
    ],
    [
      "a local id",
      supersede(LOCAL_ID),
      `--supersedes names a committed entry, but "${LOCAL_ID}" is a local one`,
      "Archive a local entry with 'ari memory <id> --archive', and write the correction with 'ari note --local'",
    ],
    [
      "an unknown --kind",
      supersede(OLD, "--kind", "rule"),
      '--kind must be one of fact, decision, constraint, pattern, gotcha, got "rule"',
      "Pass --kind fact",
    ],
  ])("%s exits 2 before the file is opened or an entry is read", async (_name, args, message, hint) => {
    repo.write(knowledgeFile(OLD), NOT_AN_ENTRY);
    const before = knowledgeTree();

    const error = await failure([...args, "--file", missingFile()], 2);

    expect(error).toEqual({ _tag: "UsageError", causes: [], exitCode: 2, hint, message });
    expect(knowledgeTree()).toEqual(before);
    expect(ledgerIds(repo)).toEqual([]);
  });

  test("refuses inside an unattended run before it reads the text, a file or an entry, while a plain note still works", async () => {
    repo.write(knowledgeFile(OLD), NOT_AN_ENTRY);

    expect(await refused([...supersede(OLD), "--file", missingFile()], RUN)).toMatchObject({
      _tag: "InsideRun",
      hint: IN_RUN_HINT,
      message: "'ari note --supersedes' refuses to run inside an unattended 'ari run' (ARI_RUN is set)",
    });
    const plain = await ari(repo, ["note", "--global", "Builds use Bun."], RUN);
    expect(plain.exitCode, plain.stderr).toBe(0);
  });
});

describe("the sleep ledger entry of a supersede", () => {
  test("is an apply without a proposal written before the files, and --sleep --undo <ledger> gives both files back", async () => {
    const old = entry({ id: OLD, kind: "decision", text: OLD_TEXT });
    addEntries(repo, old);
    const before = knowledgeTree();
    const oldBytes = repo.read(knowledgeFile(OLD));

    const result = await ariJson<Superseded>(repo, supersede(OLD, "--force", NEW_TEXT));

    const newBytes = repo.read(knowledgeFile(NEW));
    expect(ledgerEntry(repo, result.ledger)).toEqual({
      archived: [
        {
          id: OLD,
          original: { content: oldBytes, encoding: "utf8", sha256: sha256Hex(oldBytes) },
          reason: "merge",
          sha256: sha256Hex(repo.read(knowledgeFile(OLD))),
          supersededBy: NEW,
        },
      ],
      at: expect.any(String),
      created: [
        {
          id: NEW,
          kind: "decision",
          notes: [],
          origin: "merge",
          replaces: [OLD],
          sha256: sha256Hex(newBytes),
          task: null,
        },
      ],
      forced: true,
      id: result.ledger,
      kind: "apply",
      promoted: [],
      proposal: null,
      pruned: [],
      reason: `ari note --supersedes ${OLD}`,
      version: 1,
    });
    const undone = await ariJson<{ undoes: string; removed: { id: string }[]; restored: { id: string }[] }>(repo, [
      "memory",
      "--sleep",
      "--undo",
      result.ledger,
    ]);
    expect(undone).toMatchObject({ removed: [{ id: NEW }], restored: [{ id: OLD }], undoes: result.ledger });
    expect(knowledgeTree()).toEqual(before);
  });

  test("never names a file that another spelling of the new id already holds, so its ledger entry stays undoable", async () => {
    addEntries(repo, entry({ id: OLD, text: OLD_TEXT }));
    const other = ".ari/knowledge/Builds-Use-Bun-Not-Npm.md";
    repo.write(other, NOT_AN_ENTRY);
    const before = knowledgeTree();

    const result = await ari(repo, [...supersede(OLD, NEW_TEXT), "--json"]);

    expect(result.exitCode, result.stderr).toBe(0);
    const { entry: created, ledger } = JSON.parse(result.stdout) as Superseded;
    expect(created.id).toStartWith(NEW);
    expect(repo.read(other)).toBe(NOT_AN_ENTRY);
    expect(parseEntry(created.id, repo.read(knowledgeFile(created.id))).text).toBe(NEW_TEXT);
    expect(parseEntry(OLD, repo.read(knowledgeFile(OLD))).supersededBy).toBe(created.id);
    const undone = await ari(repo, ["memory", "--sleep", "--undo", ledger]);
    expect(undone.exitCode, undone.stderr).toBe(0);
    expect(knowledgeTree()).toEqual(before);
  });

  test("lets --unarchive give the old entry's original bytes back from the ledger and leaves the new entry active", async () => {
    const original = serialiseEntry(entry({ id: OLD, text: OLD_TEXT })).replaceAll("\n", "\r\n");
    repo.write(knowledgeFile(OLD), original);
    const { entry: created } = await ariJson<Superseded>(repo, supersede(OLD, NEW_TEXT));

    const restored = await ari(repo, ["memory", OLD, "--unarchive"]);

    expect(restored.exitCode, restored.stderr).toBe(0);
    expect(repo.read(knowledgeFile(OLD))).toBe(original);
    expect(parseEntry(created.id, repo.read(knowledgeFile(created.id)))).toMatchObject({
      status: "active",
      supersedes: [OLD],
    });
  });
});

describe("a plain ari note --global beside a file that cannot be parsed", () => {
  test("still writes a fact, pattern or gotcha, because the budget parses no entry for them", async () => {
    repo.write(knowledgeFile("garbled"), NOT_AN_ENTRY);

    for (const kind of ["fact", "pattern", "gotcha"]) {
      const result = await ari(repo, ["note", "--global", "--kind", kind, `The build keeps one ${kind} here.`]);
      expect(result.exitCode, `${kind}: ${result.stderr}`).toBe(0);
    }
  });
});
