import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { blockTask } from "../../src/services/workflow";
import { ari, ariJson, expectOk, startedTask } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { addEntries, entry, ledgerIds, writeProposal } from "../memory/helpers";

type Failure = { error: { _tag: string; message: string; hint: string } };
type Blocked = { id: string; question: string; status: string; withheld?: string[] };

const PRIVATE = "The staging database answers on db7.corp.internal port 6432";
const LOCAL_HOST_LABEL = /\bdb7\b/;
const GATEWAY = "The VPN gateway for staging answers on gate.example.corp.";
const VAULT = "The backup vault rotates its keys every second Tuesday of the month.";
const STAYS = "local entries stay in this clone";
const LOCAL_LOCK = "Another ari process is still changing the local knowledge";
const LOCK_TEST_TIMEOUT_MS = 60_000;
const TASK = {
  checks: { works: { run: "true" } },
  criteria: [{ checks: ["works"], id: "AC-1", text: "Works" }],
  scope: ["src/**"],
  title: "Do the work",
};

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n", "src/app.txt": "v1\n" }));

function files(directory: string): Record<string, string> {
  const path = join(repo.root, directory);
  if (!existsSync(path)) return {};
  return Object.fromEntries(
    readdirSync(path)
      .sort()
      .map((name) => [name, readFileSync(join(path, name), "utf8")]),
  );
}

async function world(): Promise<string> {
  const status = await repo.git("status", "--porcelain", "--untracked-files=all");
  return JSON.stringify({
    designs: files(".ari/designs"),
    knowledge: files(".ari/knowledge"),
    status,
    tasks: files(".ari/tasks"),
  });
}

async function refused(args: readonly string[]): Promise<Failure["error"]> {
  const before = await world();
  const result = await ari(repo, [...args, "--json"]);
  expect(result.exitCode, `${args.join(" ")}: ${result.stderr}`).toBe(1);
  const { error } = JSON.parse(result.stdout) as Failure;
  expect(error._tag).toBe("LocalCopyRefused");
  expect(await world()).toBe(before);
  return error;
}

async function localNote(text: string): Promise<string> {
  return (await ariJson<{ entry: { id: string } }>(repo, ["note", "--local", text])).entry.id;
}

function readHint(id: string): string {
  return `Read the local entry with 'ari memory ${id}' and leave out what it holds, or keep the text in local knowledge with 'ari note --local'`;
}

function recordOf(id: string): { notes: unknown[]; question: string | null; status: string } {
  return JSON.parse(repo.read(`.ari/tasks/${id}.json`));
}

describe("near copies of a local entry are refused on every committed write", () => {
  test("note --global refuses a prefixed copy, a copy without or with an extra full stop, and a copy of an archived entry", async () => {
    const host = await localNote(PRIVATE);
    const gateway = await localNote(GATEWAY);
    const copies: [string, string][] = [
      [`Remember: ${PRIVATE}`, host],
      [`${PRIVATE}.`, host],
      [GATEWAY.slice(0, -1), gateway],
      [`We know that ${GATEWAY}`, gateway],
    ];
    for (const [text, id] of copies) {
      const error = await refused(["note", "--global", text]);
      expect(error.message).toBe(`The entry repeats the local entry ${id}; ${STAYS}`);
      expect(error.hint).toBe(readHint(id));
    }

    const archived = await localNote(VAULT);
    await expectOk(repo, ["memory", archived, "--archive"]);
    expect((await refused(["note", "--global", `Note: ${VAULT}`])).message).toBe(
      `The entry repeats the local entry ${archived}; ${STAYS}`,
    );
    expect(files(".ari/knowledge")).toEqual({});
  });

  test("a task note embedding the text, or citing a local id or its digest, is refused and the record keeps no note", async () => {
    const id = await startedTask(repo, TASK);
    const local = await localNote(PRIVATE);
    const cites = `The note cites the local entry ${local}; ${STAYS}, so cite committed entries only`;

    expect((await refused(["note", `context: ${PRIVATE}`])).message).toBe(
      `The note repeats the local entry ${local}; ${STAYS}`,
    );
    for (const text of [
      `Followed ${local} for the database`,
      `Followed ${local.toUpperCase()} for the database`,
      `Hash ${local.slice("local:".length)} again`,
    ]) {
      const error = await refused(["note", text]);
      expect(error.message).toBe(cites);
      expect(error.hint).toBe(readHint(local));
    }
    expect((await refused(["note", "--global", `See ${local}`])).message).toBe(
      `The entry cites the local entry ${local}; ${STAYS}, so cite committed entries only`,
    );
    const unknown = await refused(["note", "Was local:fedcba987654 right?"]);
    expect(unknown.message).toBe("The note cites the local id local:fedcba987654; local ids stay in this clone");
    expect(unknown.hint).toBe("Leave the local id out, or keep the text in local knowledge with 'ari note --local'");
    expect(recordOf(id).notes).toEqual([]);
  });

  test("approve --answer with an embedded copy is refused: the task stays blocked and no decision entry is written", async () => {
    const id = await startedTask(repo, TASK);
    await expectOk(repo, ["task", id, "--block", "Which database should the tests use?"]);
    const local = await localNote(PRIVATE);

    const error = await refused(["approve", id, "--answer", `Use the one where ${PRIVATE.toLowerCase()}`]);
    expect(error.message).toBe(`The answer repeats the local entry ${local}; ${STAYS}`);
    expect(recordOf(id).status).toBe("blocked");
    expect(files(".ari/knowledge")).toEqual({});
  });

  test("approve --contract --reason with a local host is refused", async () => {
    const id = await startedTask(repo, TASK);
    const local = await localNote(PRIVATE);

    const error = await refused(["approve", id, "--contract", "--reason", "The checks now reach db7.corp.internal"]);
    expect(error.message).toBe(`The reason repeats a host name from the local entry ${local}; ${STAYS}`);
  });

  test("task --new refuses a local host in the title, a label or a scope glob and writes no contract", async () => {
    const local = await localNote(PRIVATE);
    const cases: [string[], string][] = [
      [["task", "--new", "Move the tests to db7.corp.internal"], "The title"],
      [["task", "--new", "Move the tests", "--label", "infra,db7.corp.internal"], "The label"],
      [["task", "--new", "Move the tests", "--scope", "src/**,hosts/db7.corp.internal/**"], "The scope"],
    ];
    for (const [args, where] of cases) {
      expect((await refused(args)).message).toBe(
        `${where} repeats a host name from the local entry ${local}; ${STAYS}`,
      );
    }
    expect(files(".ari/tasks")).toEqual({});
  });

  test("a private URL is refused without its scheme or with another scheme", async () => {
    await startedTask(repo, TASK);
    const local = await localNote("Our private docs live at https://acme-corp.com/internal-runbooks");

    expect((await refused(["note", "See acme-corp.com/internal-runbooks for the runbook"])).message).toBe(
      `The note repeats a URL from the local entry ${local}; ${STAYS}`,
    );
    expect(
      (await refused(["note", "--global", "The runbook is at http://acme-corp.com/internal-runbooks"])).message,
    ).toBe(`The entry repeats a URL from the local entry ${local}; ${STAYS}`);
  });

  test("a private host whose first label is a code receiver word is refused, and withheld from a question", async () => {
    const id = await startedTask(repo, TASK);
    const local = await localNote("The settings service for staging is config.corp.internal");

    expect((await refused(["note", "--global", "Point the client at config.corp.internal for flags"])).message).toBe(
      `The entry repeats a host name from the local entry ${local}; ${STAYS}`,
    );
    expect((await refused(["note", "Read config.corp.internal/admin/users first"])).message).toBe(
      `The note repeats a host name from the local entry ${local}; ${STAYS}`,
    );
    const blocked = await ariJson<Blocked>(repo, ["task", id, "--block", "Is config.corp.internal down?"]);
    expect(blocked.withheld).toEqual([`a host name from the local entry ${local}`]);
    expect(recordOf(id).question).toBe("Is <local text> down?");
    expect(repo.read(`.ari/tasks/${id}.json`)).not.toContain("config.corp");
  });

  test("note --global refuses a scope glob that names a local host", async () => {
    const local = await localNote(PRIVATE);

    const error = await refused([
      "note",
      "--global",
      "--scope",
      "hosts/db7.corp.internal/**",
      "Notes about the hosts.",
    ]);
    expect(error.message).toBe(`The scope repeats a host name from the local entry ${local}; ${STAYS}`);
  });
});

describe("a block question is recorded with local knowledge withheld", () => {
  test("--block exits 0, records <local text> and <local id>, reports withheld and warns in text mode", async () => {
    const id = await startedTask(repo, TASK);
    const local = await localNote(PRIVATE);
    const record = `.ari/tasks/${id}.json`;

    const blocked = await ari(repo, ["task", id, "--block", PRIVATE, "--json"]);
    expect(blocked.exitCode, blocked.stderr).toBe(0);
    const document = JSON.parse(blocked.stdout) as Blocked;
    expect(document.withheld).toContain(`the text of the local entry ${local}`);
    expect(document.question).toBe("<local text>");
    expect(recordOf(id).question).toBe("<local text>");
    expect(repo.read(record)).not.toMatch(LOCAL_HOST_LABEL);

    await expectOk(repo, ["approve", id, "--answer", "Use the fixture database."]);
    const asked = await ari(repo, [
      "task",
      id,
      "--block",
      `Is ${local} still right, or should the tests use db7.corp.internal?`,
    ]);
    expect(asked.exitCode, asked.stderr).toBe(0);
    expect(asked.stderr).toContain("warning: the question held local knowledge (");
    expect(asked.stderr).toContain(`the local id ${local}`);
    expect(asked.stderr).toContain(`a host name from the local entry ${local}`);
    expect(recordOf(id).question).toBe("Is <local id> still right, or should the tests use <local text>?");
    expect(repo.read(record)).not.toContain("local:");
    expect(repo.read(record)).not.toMatch(LOCAL_HOST_LABEL);
  });

  test("--block withholds a key that the local entry assigns to a name", async () => {
    const id = await startedTask(repo, TASK);
    const local = await localNote("Staging uses API_KEY=AbCdEf1234567890GhIjKl for the vendor");

    const blocked = await ariJson<Blocked>(repo, [
      "task",
      id,
      "--block",
      "Should CI use API_KEY=AbCdEf1234567890GhIjKl?",
    ]);
    expect(blocked.withheld).toEqual([`a long key-like string from the local entry ${local}`]);
    expect(recordOf(id).question).toBe("Should CI use API_KEY=<local text>?");
  });

  test("a question that ari composes, as the run queue does, is redacted the same way", async () => {
    const id = await startedTask(repo, TASK);
    await localNote(PRIVATE);
    const composed = `Task "${id}" ended unavailable in 3 runs in a row (cannot reach db7.corp.internal). Answer once the cause is fixed.`;

    const blocked = await blockTask(repo.root, id, composed);
    expect(blocked.record.question).toBe(
      `Task "${id}" ended unavailable in 3 runs in a row (cannot reach <local text>). Answer once the cause is fixed.`,
    );
    expect(repo.read(`.ari/tasks/${id}.json`)).not.toMatch(LOCAL_HOST_LABEL);
  });
});

describe("an unreadable local entry", () => {
  test("still guards ari done and --block, which warn, record <local text> and succeed", async () => {
    repo.write("src/out.txt", "cannot reach cache9.corp.internal\n");
    const id = await startedTask(repo, {
      checks: { reach: { run: "cat src/out.txt && false" } },
      criteria: [{ checks: ["reach"], id: "AC-1", text: "It reaches the cache" }],
      scope: ["src/**"],
      title: "Reach the cache",
    });
    await localNote(PRIVATE);
    const broken = "0123456789ab.md";
    writeFileSync(
      join(repo.root, ".git", "ari", "local", "knowledge", broken),
      "---\nkind: fact\n---\nThe build cache answers on cache9.corp.internal.\n",
    );

    const done = await ari(repo, ["done", "--json"]);
    expect(done.exitCode).toBe(1);
    expect(JSON.parse(done.stdout)).toMatchObject({ outcome: "failed" });
    expect(done.stderr).toContain("warning: Invalid knowledge entry");
    expect(done.stderr).toContain(broken);

    const blocked = await ari(repo, ["task", id, "--block", "Should the tests use cache9.corp.internal?", "--json"]);
    expect(blocked.exitCode, blocked.stderr).toBe(0);
    expect(JSON.parse(blocked.stdout)).toMatchObject({
      question: "Should the tests use <local text>?",
      status: "blocked",
      withheld: ["a host name from the local entry local:0123456789ab"],
    });
    expect(repo.read(`.ari/tasks/${id}.json`)).not.toContain("cache9");
  });
});

describe("the guard reads the local tier under its lock", () => {
  test(
    "with the local lock held, note --global and sleep --apply fail after the deadline and write nothing",
    async () => {
      await localNote(PRIVATE);
      addEntries(repo, entry({ id: "old-fact", text: "An old fact." }));
      const proposal = writeProposal(repo, {
        merges: [{ entry: { kind: "fact", text: "A merged fact about the old ways." }, replace: ["old-fact"] }],
      });
      const before = await world();
      const lock = join(repo.root, ".git", "ari", "local", "locks", "local.lock");
      writeFileSync(lock, `${process.pid}`);

      const waited = [
        await ari(repo, ["note", "--global", "A neutral fact about the build."]),
        await ari(repo, ["memory", "--sleep", "--apply", proposal]),
      ];
      rmSync(lock);

      for (const result of waited) {
        expect(result.exitCode).toBe(1);
        expect(result.stderr).toContain(LOCAL_LOCK);
      }
      expect(await world()).toBe(before);
      expect(ledgerIds(repo)).toEqual([]);
    },
    LOCK_TEST_TIMEOUT_MS,
  );
});
