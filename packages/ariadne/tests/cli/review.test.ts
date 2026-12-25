import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { until } from "@r5n/cli-core/testing";
import { ari, ariJson, expectOk, spawnAri, startedTask } from "../helpers/cli";
import { distTags, type FakeRegistry, fakeRegistry } from "../helpers/fake-registry";
import { createRepo, perTestRepo } from "../helpers/git-repo";
import { answer, changedTask } from "../helpers/review";
import { NEWER_VERSION, updateEnv } from "../helpers/update";

type Finding = { severity: string; file: string | null; line: number | null; summary: string };
type Review = {
  task: string;
  stage: string;
  agent: string;
  model: string | null;
  ok: boolean;
  verdict: string | null;
  findings: Finding[];
  problems: string[];
  question: string | null;
  exitCode: number;
  timedOut: boolean;
  durationMs: number;
};
type Gate = { gate: string; ok: boolean; summary: string; details: string[]; checks: { name: string; ok: boolean }[] };

const PASS = '{"verdict":"pass","findings":[{"severity":"minor","file":"src/feature.txt","line":1,"summary":"Terse"}]}';
const FAIL =
  '{"verdict":"fail","findings":[{"severity":"major","file":"src/feature.txt","line":null,"summary":"Empty"}]}';
const REVIEW_PACK = [
  "name: reviewed",
  "description: Implement, then an agent reviews",
  "stages:",
  "  - name: implement",
  "    instruction: Implement and let the reviewer look.",
  "    gates:",
  "      - { kind: review }",
  "      - { kind: checks, select: all, expect: pass }",
  "      - { kind: scope }",
  "",
].join("\n");

const UPDATE_CHECK_OFF = /^ARI_UPDATE_CHECK=0$/m;

const repo = perTestRepo(() => createRepo({ initialise: false }));
let seen: string;
let registry: FakeRegistry | null = null;

beforeEach(async () => {
  seen = join(repo.parent, "reviewer.log");
  repo.write("README.md", "# fixture\n");
  repo.write(".ari/packs/reviewed.yaml", REVIEW_PACK);
  await repo.commitAll("base");
  await expectOk(repo, ["install"]);
  await repo.commitAll("init");
});

afterEach(async () => {
  await registry?.stop();
  registry = null;
});

function reviewer(script: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  const record = `{ printf 'cwd=%s\\n' "$PWD"; printf 'args=%s %s\\n' "$2" "$3"; printf '%s\\n' "$1"; } > '${seen}'`;
  return { command: ["sh", "-c", `${record}; ${script}`, "judge", "{prompt}"], roles: ["review"], ...extra };
}

function configure(agents: Record<string, unknown>, rest: Record<string, unknown> = {}): void {
  const config = JSON.parse(repo.read(".ari/config.json"));
  repo.write(".ari/config.json", JSON.stringify({ ...config, agents, ...rest }, null, 2));
}

async function review(...flags: string[]): Promise<{ exitCode: number; report: Review }> {
  const result = await ari(repo, ["review", ...flags, "--json"]);
  return { exitCode: result.exitCode, report: JSON.parse(result.stdout) as Review };
}

describe("ari review", () => {
  test("runs the reviewer on a copy of the change with the contract and diff, and records nothing", async () => {
    configure({ judge: reviewer(answer(PASS)) });
    const id = await changedTask(repo);
    const record = repo.read(`.ari/tasks/${id}.json`);

    const { exitCode, report } = await review("--agent", "judge");

    expect(exitCode).toBe(0);
    expect(report).toEqual({
      agent: "judge",
      durationMs: expect.any(Number),
      exitCode: 0,
      findings: [{ file: "src/feature.txt", line: 1, severity: "minor", summary: "Terse" }],
      model: null,
      ok: true,
      problems: [],
      question: null,
      stage: "implement",
      task: id,
      timedOut: false,
      verdict: "pass",
    });
    const prompt = readFileSync(seen, "utf8");
    expect(prompt).not.toContain(`cwd=${repo.root}\n`);
    expect(prompt).toContain("The feature file exists");
    expect(prompt).toContain("- src/feature.txt");
    expect(prompt).toContain("+done");
    expect(prompt).not.toContain(`.ari/tasks/${id}.json`);
    expect(repo.read(`.ari/tasks/${id}.json`)).toBe(record);
  });

  test("starts the reviewer with the base environment unless inheritEnv opts in to all of it", async () => {
    const dump = join(repo.parent, "reviewer-env.txt");
    configure({
      broad: reviewer(`env > '${dump}.broad'; ${answer(PASS)}`, { inheritEnv: true }),
      plain: reviewer(`env > '${dump}.plain'; ${answer(PASS)}`),
    });
    await changedTask(repo);
    const options = { env: { ARI_HIDDEN: "visible-only-when-inherited", ARI_UPDATE_CHECK: "1" } };

    expect((await ari(repo, ["review", "--agent", "plain", "--json"], options)).exitCode).toBe(0);
    expect((await ari(repo, ["review", "--agent", "broad", "--json"], options)).exitCode).toBe(0);

    expect(readFileSync(`${dump}.plain`, "utf8")).not.toContain("ARI_HIDDEN");
    expect(readFileSync(`${dump}.plain`, "utf8")).toContain("PATH=");
    expect(readFileSync(`${dump}.plain`, "utf8")).toMatch(UPDATE_CHECK_OFF);
    expect(readFileSync(`${dump}.broad`, "utf8")).toContain("ARI_HIDDEN=visible-only-when-inherited");
    expect(readFileSync(`${dump}.broad`, "utf8")).toMatch(UPDATE_CHECK_OFF);
  });

  test("keeps a reviewer that runs ari update off the registry while the check is on for ari itself", async () => {
    registry = fakeRegistry(distTags({ latest: NEWER_VERSION }));
    const report = join(repo.parent, "reviewer-update.json");
    configure({
      judge: reviewer(`ari update --json > '${report}' 2>&1; ${answer(PASS)}`, { env: ["ARI_UPDATE_REGISTRY"] }),
    });
    await changedTask(repo);

    const result = await ari(repo, ["review", "--agent", "judge", "--json"], { env: updateEnv(registry.url) });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(JSON.parse(readFileSync(report, "utf8"))).toMatchObject({
      latest: null,
      reason: "ARI_UPDATE_CHECK=0 turns the update check off",
    });
    expect(registry.requests).toEqual([]);
  });

  test("exits 1 with the findings when the reviewer fails the change, and accepts one fenced JSON block", async () => {
    configure({ judge: reviewer(answer(`\`\`\`json\n${FAIL}\n\`\`\``)) });
    await changedTask(repo);

    const { exitCode, report } = await review("--agent", "judge");

    expect(exitCode).toBe(1);
    expect(report).toMatchObject({
      findings: [{ file: "src/feature.txt", line: null, severity: "major", summary: "Empty" }],
      ok: false,
      problems: [],
      verdict: "fail",
    });
  });

  test.each([
    ["no output", "true", "the review agent printed nothing"],
    ["prose", "echo 'Looks good to me.'", "the review agent's answer is not one JSON object"],
    ["JSON after prose", answer(`Here it is:\n${PASS}`), "is not one JSON object"],
    ["an unknown key", answer('{"verdict":"pass","findings":[],"score":9}'), 'has unknown key "score"'],
    [
      "a finding without a line",
      answer('{"verdict":"pass","findings":[{"severity":"info","file":null,"summary":"x"}]}'),
      "findings[0].line is required",
    ],
    [
      "an unknown severity",
      answer('{"verdict":"pass","findings":[{"severity":"high","file":null,"line":null,"summary":"x"}]}'),
      "findings[0].severity must be one of critical, major, minor, info",
    ],
    [
      "a pass with a major finding",
      answer(FAIL.replace('"fail"', '"pass"')),
      "the verdict is pass, but 1 finding(s) are critical or major",
    ],
    ["a non-zero exit", `${answer(PASS)}\nexit 3`, "the review agent exited with 3"],
    [
      "an edit in its copy",
      `echo changed >> README.md; ${answer(PASS)}`,
      "the review agent changed files in its copy of the repository",
    ],
    [
      "an untracked file in its copy",
      `touch src/new.txt; ${answer(PASS)}`,
      "the review agent changed files in its copy of the repository",
    ],
  ])("fails closed on %s", async (_, script, problem) => {
    configure({ judge: reviewer(script) });
    await changedTask(repo);

    const { exitCode, report } = await review("--agent", "judge");

    expect(exitCode).toBe(1);
    expect(report.ok).toBe(false);
    expect(report.problems.join("\n")).toContain(problem);
  });

  test("fails closed when the reviewer times out or changes the real working tree", async () => {
    configure({
      judge: reviewer(`sleep 30; ${answer(PASS)}`, { timeoutSeconds: 1 }),
      writer: reviewer(`echo sneaky >> '${join(repo.root, "src/feature.txt")}'; ${answer(PASS)}`),
    });
    await changedTask(repo);

    const slow = await review("--agent", "judge");
    expect(slow.report).toMatchObject({ ok: false, timedOut: true });
    expect(slow.report.problems).toContain("the review agent did not finish within 1 seconds");

    const writer = await review("--agent", "writer");
    expect(writer.report.problems).toContain("the working tree changed while the review ran");
  });

  test("does not wait for a process that left the reviewer's group but holds its output", async () => {
    const pidFile = join(repo.parent, "detached.pid");
    const detach = `perl -MPOSIX -e 'exit 0 if fork; POSIX::setsid(); open(my $f, ">", $ARGV[0]); print $f $$; close $f; sleep 60' '${pidFile}' 2>/dev/null`;
    configure({ judge: reviewer(`${detach}; ${answer(PASS)}`, { timeoutSeconds: 3 }) });
    await changedTask(repo);

    try {
      const { exitCode, report } = await review("--agent", "judge");

      expect(exitCode).toBe(0);
      expect(report).toMatchObject({ ok: true, timedOut: false, verdict: "pass" });
    } finally {
      await until(() => existsSync(pidFile) && readFileSync(pidFile, "utf8").length > 0, "the detached process");
      process.kill(Number(readFileSync(pidFile, "utf8")), "SIGKILL");
    }
  });

  test("chooses --agent, then routing.review, then review.agent, and passes the model", async () => {
    configure(
      {
        judge: reviewer(answer(PASS), { modelFlag: "--model" }),
        second: reviewer(answer(PASS), { model: "own", modelFlag: "--model" }),
      },
      { review: { agent: "second", command: null }, routing: { review: "judge:sharp" } },
    );
    await changedTask(repo);

    expect((await review()).report).toMatchObject({ agent: "judge", model: "sharp" });
    expect(readFileSync(seen, "utf8")).toContain("args=--model sharp\n");
    expect((await review("--agent", "second")).report).toMatchObject({ agent: "second", model: "own" });

    configure({ second: reviewer(answer(PASS)) }, { review: { agent: "second" }, routing: {} });
    expect((await review()).report.agent).toBe("second");

    configure({ second: reviewer(answer(PASS)) }, { review: { command: null }, routing: {} });
    const none = await ari(repo, ["review", "--json"]);
    expect(none.exitCode).toBe(1);
    expect(JSON.parse(none.stdout).error).toMatchObject({ _tag: "NoAgentChosen" });
  });

  test("refuses a task agent and a task that has not started", async () => {
    configure({ judge: reviewer(answer(PASS)), worker: { command: ["sh", "-c", "true", "w", "{prompt}"] } });
    await changedTask(repo);
    const refused = await ari(repo, ["review", "--agent", "worker", "--json"]);
    expect(JSON.parse(refused.stdout).error).toMatchObject({ _tag: "AgentRoleMismatch" });

    const created = await ariJson<{ id: string }>(repo, ["task", "--new", "Later"]);
    const draft = await ari(repo, ["review", "--agent", "judge", "--task", created.id, "--json"]);
    expect(JSON.parse(draft.stdout).error).toMatchObject({ _tag: "TaskNotStarted" });
  });
});

describe("the review gate with review.agent", () => {
  test("passes ari done on a pass and keeps the findings in the evidence", async () => {
    configure({ judge: reviewer(answer(PASS)) }, { review: { agent: "judge", command: null } });
    const id = await changedTask(repo, "reviewed");

    const done = await ariJson<{ outcome: string; gates: Gate[] }>(repo, ["done"]);

    expect(done.outcome).toBe("done");
    const gate = done.gates.find((candidate) => candidate.gate === "review");
    expect(gate).toMatchObject({
      checks: [{ name: "review:judge", ok: true }],
      details: ["minor src/feature.txt:1: Terse"],
      ok: true,
      summary: "the review agent judge passed the change",
    });
    const record = JSON.parse(repo.read(`.ari/tasks/${id}.json`));
    expect(record.evidence[0].gates[0].details).toEqual(["minor src/feature.txt:1: Terse"]);
    await expectOk(repo, ["verify"]);
  });

  test("keeps a passing review when ari writes a note or a knowledge entry while the reviewer runs", async () => {
    const started = join(repo.parent, "review-started");
    const release = join(repo.parent, "review-release");
    const wait = `touch '${started}'; while [ ! -f '${release}' ]; do sleep 0.02; done`;
    configure({ judge: reviewer(`${wait}; ${answer(PASS)}`) }, { review: { agent: "judge", command: null } });
    await changedTask(repo, "reviewed");

    const done = spawnAri(repo, ["done", "--json"]);
    await until(() => existsSync(started), "the reviewer to start");
    await expectOk(repo, ["note", "Progress while the review runs"]);
    await expectOk(repo, ["note", "--global", "Reviews keep the notes written meanwhile"]);
    writeFileSync(release, "");
    const [exitCode, stdout] = await Promise.all([done.exited, new Response(done.stdout).text()]);

    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout)).toMatchObject({ attempts: 0, outcome: "done" });
  });

  test("fails ari done on a fail or a malformed answer, and on a tree that a later gate changes", async () => {
    configure({ judge: reviewer(answer(FAIL)) }, { review: { agent: "judge" } });
    await changedTask(repo, "reviewed");

    const failed = await ari(repo, ["done", "--json"]);
    expect(failed.exitCode).toBe(1);
    const gates = (JSON.parse(failed.stdout) as { gates: Gate[] }).gates;
    expect(gates[0]).toMatchObject({ details: ["major src/feature.txt: Empty"], gate: "review", ok: false });

    configure({ judge: reviewer("echo maybe") }, { review: { agent: "judge" } });
    const malformed = await ariJson<{ gates: Gate[] }>(repo, ["check"]);
    expect(malformed.gates[0]?.details).toContain("the review agent's answer is not one JSON object");
  });

  test("fails when a gate after the review changes the working tree", async () => {
    configure({ judge: reviewer(answer(PASS)) }, { review: { agent: "judge" } });
    await startedTask(repo, {
      checks: { late: { run: "mkdir -p src && echo late >> src/late.txt" } },
      criteria: [{ checks: ["late"], id: "AC-1", text: "Writes late" }],
      pack: "reviewed",
      scope: ["src/**"],
      title: "Late writer",
    });

    const checked = await ariJson<{ gates: Gate[] }>(repo, ["check"]);
    expect(checked.gates[0]).toMatchObject({
      gate: "review",
      ok: false,
      summary: "the working tree changed while the gates after the review ran",
    });
  });

  test("takes a second reviewer through a command gate that runs 'ari review'", async () => {
    repo.write(
      ".ari/packs/two-reviews.yaml",
      REVIEW_PACK.replace("name: reviewed", "name: two-reviews").replace(
        "      - { kind: review }\n",
        '      - { kind: review }\n      - { kind: command, run: "ari review --agent second --json" }\n',
      ),
    );
    configure({ judge: reviewer(answer(PASS)), second: reviewer(answer(FAIL)) }, { review: { agent: "judge" } });
    await changedTask(repo, "two-reviews");

    const failed = await ari(repo, ["done", "--json"]);
    expect(failed.exitCode).toBe(1);
    const gates = (JSON.parse(failed.stdout) as { gates: Gate[] }).gates;
    expect(gates.map((gate) => [gate.gate, gate.ok])).toEqual([
      ["review", true],
      ["command", false],
      ["checks", true],
      ["scope", true],
    ]);

    configure({ judge: reviewer(answer(PASS)), second: reviewer(answer(PASS)) }, { review: { agent: "judge" } });
    expect((await ariJson<{ outcome: string }>(repo, ["done"])).outcome).toBe("done");
  });

  test("freezes the reviewer's configuration with the gates", async () => {
    configure({ judge: reviewer(answer(PASS)) }, { review: { agent: "judge" } });
    await changedTask(repo, "reviewed");

    configure({ judge: reviewer(answer(PASS), { timeoutSeconds: 5 }) }, { review: { agent: "judge" } });
    expect((await ariJson<{ gatesChanged: boolean }>(repo, ["check"])).gatesChanged).toBe(true);
  });
});
