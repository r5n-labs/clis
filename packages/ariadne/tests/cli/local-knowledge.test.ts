import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { writeProposal } from "../helpers/claude-memory";
import { ari, ariJson, expectOk, startedTask } from "../helpers/cli";
import { designText, FEATURE_CRITERIA } from "../helpers/design";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { contractText } from "../helpers/tasks";
import { addEntries, configure, entry } from "../memory/helpers";

type Entry = { id: string; kind: string; status: string; sources: string[]; scope: string[]; text: string };
type Note = { target: string; entry: Entry };
type Failure = { error: { message: string; hint: string } };
type Check = { name: string; status: string; detail: string; hint: string | null };
type Doctor = { checks: Check[]; skipped: { name: string }[] };
type GateResult = { gate: string; ok: boolean; details: string[] };

const LOCAL_ID = /^local:[0-9a-f]{12}$/;
const MARK = "(local: never copy into a committed file)";
const PRIVATE_TEXT = "The VPN gateway for staging answers on gate.example.corp.";
const NOT_A_SLUG_TEXT = "Ask the platform team before rotating the deploy keys.";

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n", "src/app.txt": "v1\n" }));

function localDirectory(): string {
  return join(repo.root, ".git", "ari", "local", "knowledge");
}

function localFiles(): Record<string, string> {
  return Object.fromEntries(
    readdirSync(localDirectory())
      .sort()
      .map((name) => [name, readFileSync(join(localDirectory(), name), "utf8")]),
  );
}

async function localNote(text: string, extra: string[] = []): Promise<Entry> {
  const note = await ariJson<Note>(repo, ["note", "--local", ...extra, text]);
  expect(note.target).toBe("local");
  return note.entry;
}

async function failure(args: string[], exitCode = 1): Promise<Failure["error"]> {
  const result = await ari(repo, [...args, "--json"]);
  expect(result.exitCode, `${args.join(" ")}: ${result.stderr}`).toBe(exitCode);
  return (JSON.parse(result.stdout) as Failure).error;
}

async function doctorCheck(name: string): Promise<Check | undefined> {
  const report = JSON.parse((await ari(repo, ["doctor", "--json"])).stdout) as Doctor;
  return report.checks.find((check) => check.name === name);
}

describe("ari note --local", () => {
  test("writes a local entry under the git common directory and leaves the repository unchanged", async () => {
    const before = await repo.git("status", "--porcelain", "--untracked-files=all");
    const written = await localNote(PRIVATE_TEXT, ["--kind", "constraint", "--scope", "src/**"]);

    expect(written).toMatchObject({ kind: "constraint", scope: ["src/**"], sources: [], status: "active" });
    expect(written.id).toMatch(LOCAL_ID);
    expect(Object.keys(localFiles())).toEqual([`${written.id.slice("local:".length)}.md`]);
    expect(await repo.git("status", "--porcelain", "--untracked-files=all")).toBe(before);
    expect(before).toBe("");
    const text = await expectOk(repo, ["note", "--local", NOT_A_SLUG_TEXT]);
    expect(text.stdout).toMatch(
      /^Added fact local:[0-9a-f]{12} to local knowledge \(this clone only, never committed\)/,
    );
  });

  test("records the active task as a source, and an entry from a linked worktree is listed in the main checkout", async () => {
    const id = await startedTask(repo, {
      checks: { works: { run: "true" } },
      criteria: [{ checks: ["works"], id: "AC-1", text: "Works" }],
      scope: ["src/**"],
      title: "Do the work",
    });
    expect((await localNote(PRIVATE_TEXT)).sources).toEqual([id]);

    const worktree = join(repo.parent, "linked");
    await repo.git("worktree", "add", "--quiet", "-b", "linked", worktree);
    const there = await ari(repo, ["note", "--local", NOT_A_SLUG_TEXT, "--json"], { cwd: worktree });
    expect(there.exitCode, there.stderr).toBe(0);
    const fromWorktree = (JSON.parse(there.stdout) as Note).entry.id;
    const listed = await ariJson<{ entries: Entry[] }>(repo, ["memory"]);
    expect(listed.entries.map((item) => item.id)).toContain(fromWorktree);
  });

  test("--local with --global, and --kind or --scope without either, exit 2", async () => {
    const both = await failure(["note", "--local", "--global", "Text"], 2);
    expect(both.hint).toBe("Pass --global for a committed entry or --local for one that stays in this clone");
    for (const flag of [
      ["--kind", "fact"],
      ["--scope", "src/**"],
    ]) {
      expect((await failure(["note", ...flag, "Text"], 2)).hint).toBe("Add --global or --local, or drop them");
    }
  });

  test("a local write past knowledge.maxBytes exits 1 and writes nothing", async () => {
    configure(repo, { maxBytes: 70, maxEntryBytes: 70 });
    await localNote(PRIVATE_TEXT);
    const before = localFiles();

    const refused = await failure(["note", "--local", NOT_A_SLUG_TEXT]);
    expect(refused.message).toContain("over knowledge.maxBytes (70)");
    expect(refused.hint).toBe("Archive local entries with 'ari memory <id> --archive'");
    expect(localFiles()).toEqual(before);
  });
});

describe("ari memory over both tiers", () => {
  test("lists, searches, shows, archives and unarchives local entries with the marker", async () => {
    addEntries(repo, entry({ id: "builds-use-bun", text: "Builds use bun, not npm." }));
    const local = await localNote(PRIVATE_TEXT, ["--kind", "constraint"]);

    const listed = await ariJson<{ entries: Entry[] }>(repo, ["memory"]);
    expect(listed.entries.map((item) => item.id)).toEqual(["builds-use-bun", local.id]);
    const text = (await expectOk(repo, ["memory"])).stdout.split("\n");
    expect(text).toContain(`${local.id} (constraint) ${MARK}: ${PRIVATE_TEXT}`);
    expect(text).toContain("builds-use-bun (fact): Builds use bun, not npm.");

    const search = await ariJson<{ matches: { entry: Entry }[] }>(repo, ["memory", "--search", "vpn", "gateway"]);
    expect(search.matches.map((match) => match.entry.id)).toEqual([local.id]);
    expect((await expectOk(repo, ["memory", "--search", "vpn", "bun"])).stdout).toMatch(
      new RegExp(`^\\d\\.\\d{2} ${local.id} \\(constraint\\) \\(local: never copy into a committed file\\): `, "m"),
    );

    const shown = await ariJson<{ entry: Entry; uses: number }>(repo, ["memory", local.id]);
    expect(Object.keys(shown).sort()).toEqual(["entry", "uses"]);
    expect((await expectOk(repo, ["memory", local.id])).stdout.split("\n")[0]).toBe(
      `${local.id} (constraint, active) ${MARK}`,
    );
    expect((await expectOk(repo, ["memory", "builds-use-bun"])).stdout).not.toContain(MARK);

    expect((await failure(["memory", local.id, "--archive"])).hint).toContain("--archive --force");
    expect(await ariJson<Entry>(repo, ["memory", local.id, "--archive", "--force"])).toMatchObject({
      id: local.id,
      status: "archived",
    });
    expect((await expectOk(repo, ["memory", "--all"])).stdout).toContain(`${local.id} (constraint) [archived] ${MARK}`);
    expect(await ariJson<Entry>(repo, ["memory", local.id, "--unarchive"])).toMatchObject({
      id: local.id,
      status: "active",
    });
    expect((await expectOk(repo, ["memory", local.id, "--archive", "--force"])).stdout).toBe(
      `Archived constraint ${local.id} ${MARK}\n`,
    );
    expect((await expectOk(repo, ["memory", local.id, "--unarchive"])).stdout).toBe(
      `Restored constraint ${local.id} ${MARK}\n`,
    );
    expect((await expectOk(repo, ["memory", "builds-use-bun", "--archive"])).stdout).toBe(
      "Archived fact builds-use-bun\n",
    );
    expect((await expectOk(repo, ["memory", "builds-use-bun", "--unarchive"])).stdout).toBe(
      "Restored fact builds-use-bun\n",
    );
    expect(await repo.git("status", "--porcelain", "--untracked-files=all")).toBe(
      "?? .ari/knowledge/builds-use-bun.md",
    );
  });
});

describe("the local tier stays out of committed copies and the sleep pass", () => {
  test("the sleep pass leaves local files alone, keeps a committed twin and counts no local bytes", async () => {
    addEntries(repo, entry({ id: "vpn-gateway", text: PRIVATE_TEXT }));
    await localNote(NOT_A_SLUG_TEXT);
    const before = localFiles();

    const preview = await ariJson<{ activeBytes: number }>(repo, ["memory", "--sleep", "--dry-run"]);
    const pass = await ariJson<{ activeBytes: number; archived: unknown[] }>(repo, ["memory", "--sleep"]);
    expect(localFiles()).toEqual(before);
    expect(preview.activeBytes).toBe(Buffer.byteLength(PRIVATE_TEXT));
    expect(pass.activeBytes).toBe(Buffer.byteLength(PRIVATE_TEXT));
    const listed = await ariJson<{ entries: Entry[] }>(repo, ["memory"]);
    expect(listed.entries.find((item) => item.id === "vpn-gateway")?.status).toBe("active");
  });

  test("sleep proposals, --global notes and task notes refuse a local id or a local text", async () => {
    addEntries(repo, entry({ id: "old-fact", text: "An old fact." }));
    const local = await localNote(PRIVATE_TEXT);
    const knowledge = (): string[] => readdirSync(join(repo.root, ".ari", "knowledge")).sort();
    const committed = knowledge();

    const named = writeProposal(repo, { archive: [local.id] }, "named.json");
    expect((await failure(["memory", "--sleep", "--apply", named])).message).toContain(
      `names the unknown entry "${local.id}"`,
    );
    const repeated = writeProposal(
      repo,
      { merges: [{ entry: { kind: "fact", text: PRIVATE_TEXT }, replace: ["old-fact"] }] },
      "repeated.json",
    );
    expect((await failure(["memory", "--sleep", "--apply", repeated])).message).toContain(
      `merges[0].entry repeats the local entry ${local.id}; local entries stay in this clone`,
    );
    expect((await failure(["note", "--global", PRIVATE_TEXT])).message).toContain(
      `The entry repeats the local entry ${local.id}; local entries stay in this clone`,
    );
    const id = await startedTask(repo, {
      checks: { works: { run: "true" } },
      criteria: [{ checks: ["works"], id: "AC-1", text: "Works" }],
      scope: ["src/**"],
      title: "Do the work",
    });
    expect((await failure(["note", `  ${PRIVATE_TEXT.toUpperCase()} `])).message).toContain(
      `The note repeats the local entry ${local.id}`,
    );
    expect(JSON.parse(repo.read(`.ari/tasks/${id}.json`)).notes).toEqual([]);
    expect(knowledge()).toEqual(committed);
  });

  test("a feature design that cites a local id or repeats a local text fails the artifact gate", async () => {
    const created = await ariJson<{ id: string; contractPath: string }>(repo, [
      "task",
      "--new",
      "Add the thing",
      "--pack",
      "feature",
      "--scope",
      "src/**",
    ]);
    const template = repo.read(`.ari/designs/${created.id}.md`);
    expect(template).toContain(
      "List the committed knowledge entries you consulted by id, one per line: - <id>: why it matters (find them with ari memory --search <words>). Never cite a local: entry or copy its text; designs are committed.",
    );
    repo.write(
      created.contractPath,
      contractText({
        checks: { feature: { run: "ls src/feature.txt" } },
        criteria: [
          { checks: ["feature"], id: "AC-1", text: "The feature file exists" },
          { checks: ["feature"], id: "AC-2", text: "The feature file is documented" },
        ],
        pack: "feature",
        scope: ["src/**"],
        title: "Add the thing",
      }),
    );
    await repo.commitAll("contract");
    await expectOk(repo, ["task", created.id, "--start"]);
    const local = await localNote(PRIVATE_TEXT);
    await localNote("Short phrase here.");
    const path = `.ari/designs/${created.id}.md`;
    const artifact = async (context: string): Promise<GateResult | undefined> => {
      repo.write(path, designText("Add the thing", { "Acceptance criteria": FEATURE_CRITERIA, Context: context }));
      const checked = JSON.parse((await ari(repo, ["check", "--json"])).stdout) as { gates: GateResult[] };
      return checked.gates.find((gate) => gate.gate === "artifact");
    };

    expect(await artifact(`- ${local.id}: the gateway`)).toMatchObject({
      details: [
        `${path} cites the local entry ${local.id}; local entries stay in this clone, so cite committed entries only`,
      ],
      ok: false,
    });
    expect(await artifact(`We know that ${PRIVATE_TEXT.toLowerCase()}`)).toMatchObject({
      details: [`${path} repeats the text of the local entry ${local.id}; local entries stay in this clone`],
      ok: false,
    });
    expect(await artifact("Short phrase here. Nothing private.")).toMatchObject({ ok: true });

    const record = `.ari/tasks/${created.id}.json`;
    for (const context of [`- ${local.id}: the gateway`, `We know that ${PRIVATE_TEXT.toLowerCase()}`]) {
      repo.write(path, designText("Add the thing", { "Acceptance criteria": FEATURE_CRITERIA, Context: context }));
      const done = await ari(repo, ["done", "--json"]);
      expect(done.exitCode).toBe(1);
      expect(done.stdout).toContain(local.id);
      expect(repo.read(record)).not.toContain("local:");
      expect(repo.read(record)).toContain("the local entry <local id>; local entries stay in this clone");
    }
  });
});

describe("ari doctor and the local tier", () => {
  test("checks local knowledge only once it exists: pass, warn past the budget, fail on an unreadable entry", async () => {
    expect(await doctorCheck("local knowledge")).toBeUndefined();
    const local = await localNote(PRIVATE_TEXT);

    expect(await doctorCheck("local knowledge")).toMatchObject({
      detail: `1 local entry, ${Buffer.byteLength(PRIVATE_TEXT)} of 60000 bytes of active local knowledge`,
      status: "ok",
    });
    configure(repo, { maxBytes: 10, maxEntryBytes: 10 });
    expect(await doctorCheck("local knowledge")).toMatchObject({
      hint: "Archive local entries with 'ari memory <id> --archive'",
      status: "warn",
    });
    const file = join(localDirectory(), `${local.id.slice("local:".length)}.md`);
    writeFileSync(file, "not an entry\n");
    const broken = await doctorCheck("local knowledge");
    expect(broken?.status).toBe("fail");
    expect(broken?.detail).toContain(file);

    repo.write(".ari/config.json", "{");
    const report = JSON.parse((await ari(repo, ["doctor", "--json"])).stdout) as Doctor;
    expect(report.skipped.map((skip) => skip.name)).toEqual([
      "trust",
      "decision signing",
      "agent binaries",
      "tasks",
      "sleep",
      "knowledge size",
      "snapshots",
    ]);
    expect(report.checks.find((check) => check.name === "local knowledge")).toBeUndefined();
  });
});
