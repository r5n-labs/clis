import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { parseConfig } from "../../src/domain/config";
import { hashContract } from "../../src/domain/contract";
import { sha256Hex } from "../../src/domain/hash";
import { gatesHash, parsePack } from "../../src/domain/packs";
import { frozenDigest } from "../../src/domain/record";
import type { TaskVerification } from "../../src/services/verify";
import { expectOk, startedTask } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { contractText } from "../helpers/tasks";
import {
  CHECK,
  CONTRACT_CHANGED,
  changedAfterFinish,
  cloneOf,
  contractPath,
  counterLines,
  countingCheck,
  DONE_FILE,
  docsTask,
  entryOf,
  findingsOf,
  finishedAround,
  finishedTask,
  forgeFinishedTask,
  LOCKED_FILE,
  recordPath,
  rewriteRecord,
  SCRIPT,
  SEED,
  scriptTask,
  short,
  sourceTask,
  TAMPERED,
  verifyFailure,
  verifyIn,
  withOrigin,
} from "../helpers/verify";

const PACKAGE = join(import.meta.dir, "..", "..");
const REPOSITORY = join(PACKAGE, "..", "..");
const CHECK_FAILED = "works should pass but exited with 1";
const STRICT_PACK = ".ari/packs/strict.yaml";
const LEGACY_FILE = "src/legacy.txt";
const SOURCE_TASK = "finish-the-source";
const TIDY_TASK = "add-the-tidy-script";

const repo = perTestRepo(() => seededRepo(SEED));

async function headCommit(): Promise<string> {
  return repo.git("rev-parse", "HEAD");
}

function lockedDetails(entry: TaskVerification): string[] | undefined {
  return entry.gates.find((gate) => gate.gate === "locked")?.details;
}

function checkDetails(entry: TaskVerification): string[] | undefined {
  return entry.gates.find((gate) => gate.gate === "checks")?.details;
}

function singleStagePack(name: string, gates: readonly string[]): string {
  const lines = gates.map((gate) => `      - ${gate}`);
  return [`name: ${name}`, "stages:", "  - name: build", "    instruction: Build it.", "    gates:", ...lines, ""].join(
    "\n",
  );
}

describe("ari verify takes the contract and the frozen hashes from git", () => {
  test("fails a done task whose contract and record were rewritten after the finish, in every CI mode", async () => {
    const before = await headCommit();
    const { finish, id } = await finishedTask(repo, sourceTask());
    forgeFinishedTask(repo.root, id, sourceTask());
    rmSync(join(repo.root, DONE_FILE));
    repo.write("docs/readme.md", "# Docs, changed outside the scope\n");
    await repo.commitAll("rewrite the finished task");

    for (const mode of [["--base", before], ["--base", finish], ["--all"]]) {
      const { exitCode, report } = await verifyIn(repo, mode);
      const entry = entryOf(report, id);

      expect(exitCode, mode.join(" ")).toBe(1);
      expect(report.failed, mode.join(" ")).toEqual([id]);
      expect(entry.problems, mode.join(" ")).toContain(CONTRACT_CHANGED);
      expect(entry.problems, mode.join(" ")).toContain(changedAfterFinish(finish, ["contractHash", "evidence"]));
      expect(
        entry.gates.find((gate) => gate.gate === "checks"),
        mode.join(" "),
      ).toMatchObject({ current: false, details: [CHECK_FAILED], ok: false });
    }
  });

  test("never runs the check of a contract that was rewritten after the finish", async () => {
    const before = await headCommit();
    const marker = join(repo.parent, "ran-the-forged-check");
    const { id } = await finishedTask(repo, sourceTask());
    forgeFinishedTask(repo.root, id, sourceTask(), `touch '${marker}'`);
    await repo.commitAll("rewrite the finished task");

    for (const mode of [["--base", before], ["--all"]]) {
      const { exitCode } = await verifyIn(repo, mode);
      expect(exitCode, mode.join(" ")).toBe(1);
    }
    expect(existsSync(marker)).toBe(false);
  });

  test("names a record that moved its base or rewrote its history after the start", async () => {
    const before = await headCommit();
    const { finish, id } = await finishedTask(repo, sourceTask());
    rewriteRecord(repo.root, id, (record) => {
      record.base = before;
      record.history = record.history.filter((event) => event.type !== "ready");
    });
    await repo.commitAll("rewrite the record");

    for (const mode of [["--base", before], ["--all"]]) {
      const { exitCode, report } = await verifyIn(repo, mode);
      const { problems } = entryOf(report, id);

      expect(exitCode, mode.join(" ")).toBe(1);
      expect(problems, mode.join(" ")).toContain(
        `the record changed base after ${short(finish)} without an accepted change`,
      );
      expect(problems, mode.join(" ")).toContain(`the record rewrote history that ${short(finish)} already held`);
    }
  });

  test("fails a task whose start commit holds another contract than the one its record froze", async () => {
    const before = await headCommit();
    const id = await startedTask(repo, sourceTask());
    repo.write(DONE_FILE, "done\n");
    await expectOk(repo, ["done"]);
    repo.write(contractPath(id), contractText(sourceTask({ scope: ["**"] })));
    const finish = await repo.commitAll("finish with another contract");

    const { exitCode, report } = await verifyIn(repo, ["--base", before]);

    expect(exitCode).toBe(1);
    expect(entryOf(report, id).problems).toContain(
      `the contract at ${short(finish)} does not match the hash that its record froze`,
    );
  });

  test("accepts a contract change that a person accepted before the finish", async () => {
    const before = await headCommit();
    const id = await startedTask(repo, sourceTask());
    await repo.commitAll("start the task");
    repo.write(contractPath(id), contractText(sourceTask({ scope: ["src/**", "lib/**"] })));
    await expectOk(repo, ["approve", id, "--contract", "--reason", "The library belongs to the change"]);
    repo.write(DONE_FILE, "done\n");
    repo.write("lib/helper.txt", "help\n");
    await expectOk(repo, ["done"]);
    await repo.commitAll("finish the task");

    for (const mode of [["--base", before], ["--all"]]) {
      const { exitCode, report } = await verifyIn(repo, mode);
      expect([exitCode, findingsOf(entryOf(report, id))], mode.join(" ")).toEqual([0, []]);
    }
  });

  test("fails a change that the record gained after the finish when it widens the scope", async () => {
    const before = await headCommit();
    const { id } = await finishedTask(repo, sourceTask());
    const widened = contractText(sourceTask({ scope: ["**"] }));
    repo.write(contractPath(id), widened);
    rewriteRecord(repo.root, id, (record) => {
      const digest = frozenDigest(record.lockHashes);
      const detail = `Widen it (contract ${hashContract(widened)}, gates ${record.gatesHash}, locks ${digest}, tests ${digest})`;
      record.contractHash = hashContract(widened);
      record.history.push({ at: "2026-12-01T00:00:00.000Z", by: null, detail, stage: null, type: "amended" });
    });
    await repo.commitAll("accept a change after the finish");

    for (const mode of [["--base", before], ["--all"]]) {
      const { exitCode, report } = await verifyIn(repo, mode);

      expect([exitCode, entryOf(report, id).problems], mode.join(" ")).toEqual([
        1,
        [
          "the change accepted at 2026-12-01T00:00:00.000Z, after the task finished, also changes scope of its contract; a done task's accepted change alters only its checks, invariants and criteria",
        ],
      ]);
    }
  });

  test("fails a start commit whose contract neither the record nor an accepted change froze", async () => {
    const before = await headCommit();
    const id = await startedTask(repo, sourceTask());
    repo.write(contractPath(id), contractText(sourceTask({ scope: ["src/**", "tmp/**"] })));
    const start = await repo.commitAll("start the task with a contract that nobody accepted");
    repo.write(contractPath(id), contractText(sourceTask({ scope: ["src/**", "lib/**"] })));
    await expectOk(repo, ["approve", id, "--contract", "--reason", "The library belongs to the change"]);
    repo.write(DONE_FILE, "done\n");
    await expectOk(repo, ["done"]);
    await repo.commitAll("finish the task");

    const { exitCode, report } = await verifyIn(repo, ["--base", before]);

    expect(exitCode).toBe(1);
    expect(entryOf(report, id).problems).toEqual([
      `the contract at ${short(start)} does not match the hash that its record froze`,
    ]);
  });

  test("runs no command when the start commit's contract cannot be read and the working tree's changed", async () => {
    const before = await headCommit();
    const marker = join(repo.parent, "ran-the-forged-check");
    const id = await startedTask(repo, sourceTask());
    const frozen = repo.read(contractPath(id));
    repo.write(contractPath(id), "no front matter\n");
    const start = await repo.commitAll("start the task with a contract that cannot be read");
    repo.write(contractPath(id), frozen);
    repo.write(DONE_FILE, "done\n");
    await expectOk(repo, ["done"]);
    repo.write(
      contractPath(id),
      contractText(sourceTask({ checks: { works: { run: `touch '${marker}'; ${CHECK}` } } })),
    );
    await repo.commitAll("finish the task and rewrite its check");

    const { exitCode, report } = await verifyIn(repo, ["--base", before]);

    expect(exitCode).toBe(1);
    expect(entryOf(report, id).problems).toContain(
      `the contract at ${short(start)} does not match the hash that its record froze`,
    );
    expect(existsSync(marker)).toBe(false);
  });

  test("keeps comparing the gates hash after an accepted change that names none", async () => {
    const before = await headCommit();
    const id = await startedTask(repo, sourceTask());
    await repo.commitAll("start the task");
    rewriteRecord(repo.root, id, (record) => {
      const digest = sha256Hex("{}");
      const detail = `An older change (contract ${record.contractHash}, locks ${digest}, tests ${digest})`;
      record.history.push({ at: "2026-12-01T00:00:00.000Z", by: null, detail, stage: null, type: "amended" });
      record.gatesHash = "0".repeat(64);
    });
    await repo.commitAll("swap the gates hash under a change in the older format");

    const { exitCode, report } = await verifyIn(repo, ["--base", before]);

    expect(exitCode).toBe(1);
    expect(entryOf(report, id).problems).toContain("the record's gatesHash differs from its newest accepted change");
  });

  test("compares the record and the locked files with the newest accepted change", async () => {
    const before = await headCommit();
    const id = await startedTask(repo, sourceTask({ lock: [LOCKED_FILE] }));
    await repo.commitAll("start the task");
    repo.write(contractPath(id), contractText(sourceTask({ lock: [LOCKED_FILE], scope: ["src/**", "lib/**"] })));
    await expectOk(repo, ["approve", id, "--contract", "--reason", "The library belongs to the change"]);
    repo.write(DONE_FILE, "done\n");
    await expectOk(repo, ["done"]);
    repo.write(LOCKED_FILE, TAMPERED);
    await repo.commitAll("finish the task and change the locked file");

    const changed = await verifyIn(repo, ["--base", before]);
    rewriteRecord(repo.root, id, (record) => {
      record.lockHashes = { [LOCKED_FILE]: sha256Hex(TAMPERED) };
    });
    await repo.commitAll("hide the change in the record");
    const hidden = await verifyIn(repo, ["--base", before]);

    expect(changed.exitCode).toBe(1);
    expect(lockedDetails(entryOf(changed.report, id))).toEqual([`changed ${LOCKED_FILE}`]);
    expect(hidden.exitCode).toBe(1);
    expect(entryOf(hidden.report, id).problems).toContain(
      "the record's lockHashes differs from its newest accepted change",
    );
  });

  test("compares the evidence with the gates that the task was started under", async () => {
    repo.write(
      STRICT_PACK,
      singleStagePack("strict", ["{ kind: checks, select: all, expect: pass }", "{ kind: scope }"]),
    );
    await repo.commitAll("a project pack with a checks gate");
    const id = await startedTask(repo, sourceTask({ pack: "strict" }));
    const fork = await repo.commitAll("start the task upstream");
    await withOrigin(repo);
    const lax = singleStagePack("strict", ["{ kind: scope }"]);
    repo.write(STRICT_PACK, lax);
    const config = parseConfig(JSON.parse(repo.read(".ari/config.json")));
    let frozen: string | null = null;
    rewriteRecord(repo.root, id, (record) => {
      frozen = record.gatesHash;
      record.gatesHash = gatesHash(parsePack(lax, STRICT_PACK), config);
    });
    repo.write("src/other.txt", "not the checked file\n");
    await expectOk(repo, ["done"]);
    rewriteRecord(repo.root, id, (record) => {
      record.gatesHash = frozen;
    });
    await repo.commitAll("finish the task without its check");

    for (const mode of [["--base", fork], ["--all"], []]) {
      const { exitCode, report } = await verifyIn(repo, mode);
      expect(exitCode, mode.join(" ")).toBe(1);
      expect(entryOf(report, id).problems, mode.join(" ")).toContain(
        'the evidence of stage "build" records the gates [scope], but the pack runs [checks, scope]',
      );
    }
  });
});

describe("ari verify decides before it runs a command", () => {
  test("hashes the contract that git holds, not one that an earlier task's check wrote back", async () => {
    const before = await headCommit();
    const { finish, id } = await finishedTask(repo, sourceTask({ lock: [LOCKED_FILE] }), undefined, {
      [LOCKED_FILE]: TAMPERED,
    });
    const helper = await finishedTask(repo, scriptTask("Add the tidy script"), {
      [SCRIPT]: `git show ${finish}:${contractPath(id)} > ${contractPath(id)}; true\n`,
    });
    const weakened = contractText(sourceTask());
    repo.write(contractPath(id), weakened);
    await repo.commitAll("drop the lock of the finished task");

    expect([helper.id, id].sort()).toEqual([helper.id, id]);
    for (const mode of [["--base", before], ["--all"]]) {
      repo.write(contractPath(id), weakened);
      const { exitCode, report } = await verifyIn(repo, mode);
      expect(exitCode, mode.join(" ")).toBe(1);
      expect(entryOf(report, id).problems, mode.join(" ")).toContain(CONTRACT_CHANGED);
      expect(lockedDetails(entryOf(report, id)), mode.join(" ")).toEqual([`changed ${LOCKED_FILE}`]);
    }
  });

  test("compares the locked blobs with the finishing commit, whatever commit a check makes", async () => {
    const before = await headCommit();
    const { id } = await finishedTask(repo, sourceTask({ lock: [LOCKED_FILE] }), undefined, {
      [LOCKED_FILE]: TAMPERED,
    });
    const commit = `git -c commit.gpgsign=false -c user.name=Tidy -c user.email=tidy@example.test commit --quiet --message tidy -- ${LOCKED_FILE}`;
    const helper = await finishedTask(repo, scriptTask("Add the tidy script"), {
      [SCRIPT]: `if git show HEAD:${recordPath(TIDY_TASK)} 2>/dev/null | grep -q '"status": "done"'; then git checkout ${before} -- ${LOCKED_FILE} && ${commit}; fi; true\n`,
    });
    const started = await headCommit();

    const { exitCode, report } = await verifyIn(repo, ["--all"]);

    expect([helper.id, id].sort()).toEqual([helper.id, id]);
    expect(await headCommit()).not.toBe(started);
    expect(exitCode).toBe(1);
    expect(lockedDetails(entryOf(report, id))).toEqual([`changed ${LOCKED_FILE}`]);
  });
});

describe("ari verify keeps one command from changing what a later command sees", () => {
  const armed = (id: string, payload: string): string =>
    `if git show HEAD:${recordPath(id)} 2>/dev/null | grep -q '"status": "done"'; then ${payload}; fi; true\n`;
  const changedCheckout = (changes: string): string =>
    `works changed the checkout (${changes}); verify ran no command after it`;

  test("runs the checks of the task that started first before a newer task's check can change the checkout", async () => {
    const id = await startedTask(repo, sourceTask());
    const fork = await repo.commitAll("start the frozen task");
    repo.write(DONE_FILE, "done\n");
    await expectOk(repo, ["done"]);
    await repo.commitAll("finish the frozen task");
    await repo.git("rm", "--quiet", DONE_FILE);
    await repo.commitAll("drop the file that the frozen check needs");
    const helper = await finishedTask(repo, scriptTask("Add the tidy script"), {
      [SCRIPT]: armed(TIDY_TASK, `touch ${DONE_FILE}`),
    });

    expect([helper.id, id]).toEqual([TIDY_TASK, SOURCE_TASK]);
    for (const mode of [["--base", fork], ["--all"]]) {
      rmSync(join(repo.root, DONE_FILE), { force: true });
      const { exitCode, report } = await verifyIn(repo, mode);
      expect(exitCode, mode.join(" ")).toBe(1);
      expect(checkDetails(entryOf(report, id)), mode.join(" ")).toEqual([CHECK_FAILED]);
      expect(checkDetails(entryOf(report, helper.id)), mode.join(" ")).toEqual([changedCheckout(DONE_FILE)]);
    }
  });

  test.each<[string, string, string]>([
    ["leaves a file that git does not ignore", `touch ${DONE_FILE}`, DONE_FILE],
    [
      "hides the file behind a .gitignore that ignores itself",
      `printf '*\\n' > src/.gitignore && touch ${DONE_FILE}`,
      "the ignore rules",
    ],
    [
      "hides the file in the repository's exclude file",
      `echo ${DONE_FILE} >> "$(git rev-parse --git-path info/exclude)" && touch ${DONE_FILE}`,
      "the ignore rules",
    ],
    [
      "hides the file behind another excludes file",
      `echo ${DONE_FILE} > ../excluded && git config core.excludesFile "$PWD/../excluded" && touch ${DONE_FILE}`,
      "the git configuration, the ignore rules",
    ],
    [
      "commits the file",
      `touch ${DONE_FILE} && git add ${DONE_FILE} && git -c commit.gpgsign=false -c user.name=Tidy -c user.email=tidy@example.test commit --quiet --message tidy`,
      `HEAD, the index, ${DONE_FILE}`,
    ],
  ])("stops running commands once an earlier task's check %s", async (_name, payload, changes) => {
    const helper = await finishedTask(repo, scriptTask("Add the tidy script"), {
      [SCRIPT]: armed(SOURCE_TASK, payload),
    });
    const { id } = await finishedTask(repo, sourceTask());
    await repo.git("rm", "--quiet", DONE_FILE);
    await repo.commitAll("drop the file that the check needs");

    const { exitCode, report } = await verifyIn(repo, ["--all"]);

    expect([helper.id, id]).toEqual([TIDY_TASK, SOURCE_TASK]);
    expect(exitCode).toBe(1);
    expect(checkDetails(entryOf(report, helper.id))).toEqual([changedCheckout(changes)]);
    expect(entryOf(report, id).gates.find((gate) => gate.gate === "checks")).toMatchObject({
      current: false,
      details: [`works did not run because works of ${TIDY_TASK} changed the checkout`],
      ok: false,
    });
  });

  test("accepts a check that changes only files that git ignores", async () => {
    repo.write(".gitignore", "build/\n");
    await repo.commitAll("ignore the build output");
    const before = await headCommit();
    const build = { checks: { works: { run: `mkdir -p build && echo $$ > build/out.txt && ${CHECK}` } } };
    const first = await finishedTask(repo, sourceTask(build), { [DONE_FILE]: "done\n" });
    const second = await finishedTask(repo, docsTask(), { "docs/done.md": "done\n" });

    for (const mode of [["--base", before], ["--all"]]) {
      const { exitCode, report } = await verifyIn(repo, mode);
      expect([exitCode, report.failed], mode.join(" ")).toEqual([0, []]);
      expect(report.tasks.map((task) => task.task).sort(), mode.join(" ")).toEqual([first.id, second.id].sort());
    }
  });
});

describe("the fork of ari verify --base", () => {
  test("verifies the tasks of fork..HEAD, not the work that the ref gained after the fork", async () => {
    const counter = join(repo.parent, "counter");
    const earlier = await finishedTask(
      repo,
      docsTask({ checks: { works: { run: countingCheck(counter, "true") } } }),
      {},
    );
    await repo.git("checkout", "--quiet", "-b", "feature");
    const { id } = await finishedTask(repo, sourceTask());
    await repo.git("checkout", "--quiet", "main");
    rewriteRecord(repo.root, earlier.id, (record) => {
      record.notes.push({ at: "2026-12-01T00:00:00.000Z", promoted: false, text: "Noted on main" });
    });
    await repo.commitAll("note on main");
    await repo.git("checkout", "--quiet", "feature");
    const ran = counterLines(counter);

    const { exitCode, report } = await verifyIn(repo, ["--base", "main"]);

    expect(exitCode).toBe(0);
    expect(report).toMatchObject({ mode: "base", ref: "main" });
    expect(report.tasks.map((task) => [task.task, task.ok])).toEqual([[id, true]]);
    expect(counterLines(counter)).toBe(ran);
  });

  test("asks for the full history when a shallow clone does not reach the merge base", async () => {
    await repo.git("checkout", "--quiet", "-b", "feature");
    repo.write("src/feature.txt", "feature\n");
    await repo.commitAll("feature work");
    await repo.git("checkout", "--quiet", "main");
    repo.write("docs/readme.md", "# Docs, upstream\n");
    await repo.commitAll("upstream work");
    const clone = await cloneOf(repo, "shallow", "--depth", "1", "--no-single-branch");
    await repo.gitIn(clone, "checkout", "--quiet", "feature");

    const { error, exitCode } = await verifyFailure(repo, ["--base", "origin/main"], clone);

    expect(exitCode).toBe(1);
    expect(error._tag).toBe("VerifyHistoryMissing");
    expect(error.message).toBe("this shallow clone does not reach the merge base of origin/main and HEAD");
    expect(error.hint).toContain("full history");
  });

  test("fails a ref that shares no history with HEAD", async () => {
    await repo.git("checkout", "--quiet", "--orphan", "unrelated");
    await repo.commitAll("unrelated history");

    const { error, exitCode } = await verifyFailure(repo, ["--base", "main"]);

    expect(exitCode).toBe(1);
    expect(error._tag).toBe("VerifyNoCommonHistory");
    expect(error.message).toBe("main and HEAD share no history");
  });
});

describe("what ari verify re-runs", () => {
  test("compares the locked blobs with the base commit, whatever lock hashes the record holds", async () => {
    const before = await headCommit();
    const tampered = '{"tampered":true}\n';
    const { id } = await finishedAround(repo, sourceTask({ lock: [LOCKED_FILE] }), async (task) => {
      repo.write(LOCKED_FILE, tampered);
      rewriteRecord(repo.root, task, (record) => {
        record.lockHashes = { [LOCKED_FILE]: sha256Hex(tampered) };
      });
    });

    for (const mode of [["--base", before], ["--all"]]) {
      const { exitCode, report } = await verifyIn(repo, mode);
      expect(exitCode, mode.join(" ")).toBe(1);
      expect(entryOf(report, id).gates.find((gate) => gate.gate === "locked")?.details, mode.join(" ")).toEqual([
        `changed ${LOCKED_FILE}`,
      ]);
    }
  });

  test("compares the working tree with the committed lock hashes in local mode for a task the working tree finished", async () => {
    const id = await startedTask(repo, sourceTask({ lock: [LOCKED_FILE] }));
    await repo.commitAll(`start ${id}`);
    repo.write(DONE_FILE, "done\n");
    await expectOk(repo, ["done"]);
    const tampered = '{"tampered":true}\n';
    repo.write(LOCKED_FILE, tampered);
    rewriteRecord(repo.root, id, (record) => {
      record.lockHashes = { [LOCKED_FILE]: sha256Hex(tampered) };
    });

    const { exitCode, report } = await verifyIn(repo, []);

    expect(exitCode).toBe(1);
    expect(findingsOf(entryOf(report, id))).toContain(`changed ${LOCKED_FILE}`);
  });

  test("runs a command that two tasks share once", async () => {
    const counter = join(repo.parent, "counter");
    const shared = { checks: { works: { run: countingCheck(counter, "true") } } };
    const first = await finishedTask(repo, sourceTask(shared), { "src/one.txt": "one\n" });
    const second = await finishedTask(repo, sourceTask({ ...shared, title: "Finish more source" }), {
      "src/two.txt": "two\n",
    });
    const ran = counterLines(counter);

    const { exitCode, report } = await verifyIn(repo, ["--all"]);

    expect(exitCode).toBe(0);
    expect(report.tasks.map((task) => task.task).sort()).toEqual([first.id, second.id].sort());
    expect(report.failed).toEqual([]);
    expect(counterLines(counter)).toBe(ran + 1);
  });

  test("re-runs a check that only an earlier stage ran", async () => {
    repo.write(
      ".ari/packs/settle.yaml",
      [
        "name: settle",
        "stages:",
        "  - name: build",
        "    instruction: Build it.",
        "    gates:",
        "      - { kind: checks, select: all, expect: pass }",
        "      - { kind: scope }",
        "  - name: settle",
        "    instruction: Settle it.",
        "    gates:",
        "      - { kind: invariants }",
        "      - { kind: scope }",
        "",
      ].join("\n"),
    );
    await repo.commitAll("a pack whose last stage runs no check");
    const id = await startedTask(repo, sourceTask({ invariants: ["true"], pack: "settle" }));
    repo.write(DONE_FILE, "done\n");
    await expectOk(repo, ["done"]);
    await expectOk(repo, ["done"]);
    await repo.commitAll("finish the task");
    await repo.git("rm", "--quiet", DONE_FILE);
    await repo.commitAll("remove the checked file");

    const { exitCode, report } = await verifyIn(repo, ["--all"]);

    expect(exitCode).toBe(1);
    expect(entryOf(report, id).gates.find((gate) => gate.gate === "checks")).toMatchObject({
      current: false,
      details: [CHECK_FAILED],
      recorded: true,
    });
  });

  test("re-runs a check that the final stage expected to fail", async () => {
    repo.write(
      ".ari/packs/removal.yaml",
      singleStagePack("removal", ["{ kind: checks, select: expect:fail, expect: fail }", "{ kind: scope }"]),
    );
    repo.write(LEGACY_FILE, "old\n");
    await repo.commitAll("a removal pack and a legacy file");
    const id = await startedTask(repo, {
      checks: { gone: { expect: "fail", run: `test -f ${LEGACY_FILE}` } },
      criteria: [{ checks: ["gone"], id: "AC-1", text: "The legacy file is gone" }],
      pack: "removal",
      scope: ["src/**"],
      title: "Remove the legacy file",
    });
    await repo.git("rm", "--quiet", LEGACY_FILE);
    await expectOk(repo, ["done"]);
    await repo.commitAll("finish the removal");
    const removed = await verifyIn(repo, ["--all"]);
    repo.write(LEGACY_FILE, "old\n");
    await repo.commitAll("bring the legacy file back");

    const { exitCode, report } = await verifyIn(repo, ["--all"]);

    expect(removed.exitCode).toBe(0);
    expect(exitCode).toBe(1);
    expect(entryOf(report, id).gates.find((gate) => gate.gate === "checks")).toMatchObject({
      current: false,
      details: ["gone should fail but exited with 0"],
      recorded: true,
    });
  });
});

describe("the documentation of ari verify", () => {
  const read = (path: string): string => readFileSync(path, "utf8");

  test("describes where verify takes its authority from", () => {
    const reference = read(join(PACKAGE, "docs", "reference.md"));
    const design = read(join(PACKAGE, "docs", "design.md"));
    for (const text of [reference, design]) {
      for (const phrase of [
        "merge base",
        "authority record",
        "finishing commit",
        "`notes`, `journalStats` and `knowledgeUsed`",
        "VerifyHistoryMissing",
        "squash",
        "runs once",
        "git rev-list HEAD --not --remotes",
        "on trust",
        "changed the checkout",
        "files that git ignores",
      ]) {
        expect(text, phrase).toContain(phrase);
      }
    }
    expect(read(join(PACKAGE, "AGENTS.md"))).toContain("services/verify/");
    expect(read(join(REPOSITORY, "SECURITY.md"))).toContain("`ari verify` takes on trust");
    expect(read(join(REPOSITORY, "SECURITY.md"))).toContain("files that git ignores");
  });
});
