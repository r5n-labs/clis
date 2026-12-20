import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  projectMemory,
  turnAutoMemoryOff,
  writeProposal as writeImportProposal,
  writeMemory,
} from "../helpers/claude-memory";
import { ari, ariJson, expectOk, startedTask } from "../helpers/cli";
import { designText, FEATURE_CRITERIA } from "../helpers/design";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { reviewedTask, reviewerBehaviour } from "../helpers/run";
import { contractText } from "../helpers/tasks";
import { addEntries, entry, memoryTree, seedProposalFixture, writeProposal } from "../memory/helpers";

type GateResult = { gate: string; ok: boolean; summary: string; details: string[] };
type CheckEvidence = { outputTail: string };
type RecordedGate = GateResult & { checks: CheckEvidence[] };
type TaskRecord = {
  status: string;
  evidence: unknown[];
  history: { type: string }[];
  lastFailure: { gates: RecordedGate[] } | null;
};
type Failure = { error: { _tag: string; message: string; hint: string } };
type Blocked = { question: string | null; status: string };
type Done = { outcome: string; gates: GateResult[] };

const PRIVATE = "The staging database answers on db7.corp.internal port 6432";
const LOCAL_HOST_LABEL = /\bdb7\b/;
const GATEWAY = "The VPN gateway for staging answers on gate.example.corp.";
const SENTENCE = "Ask the platform team before you rotate the deploy keys on a Friday afternoon";
const CONVENTION = "Run the whole test suite before you push any change to the main branch.";
const STAYS = "local entries stay in this clone";
const MANY_ENTRIES = 8;
const GIT_READS = ["built-in: git ls-tree", "built-in: git cat-file"];
const TASK = {
  checks: { works: { run: "true" } },
  criteria: [{ checks: ["works"], id: "AC-1", text: "Works" }],
  scope: ["src/**"],
};

const repo = perTestRepo(() =>
  seededRepo({
    "README.md": "# fixture\n",
    "src/app.txt": "v1\n",
    "src/out.txt": "cannot reach cache9.corp.internal\n",
  }),
);

async function localNote(text: string): Promise<string> {
  return (await ariJson<{ entry: { id: string } }>(repo, ["note", "--local", text])).entry.id;
}

async function failureOf(args: readonly string[]): Promise<string> {
  return (await refusalOf(args)).message;
}

async function refusalOf(args: readonly string[]): Promise<Failure["error"]> {
  const result = await ari(repo, [...args, "--json"]);
  expect(result.exitCode, `${args.join(" ")}: ${result.stderr}`).toBe(1);
  return (JSON.parse(result.stdout) as Failure).error;
}

async function contractRefusal(args: readonly string[]): Promise<string> {
  const error = await refusalOf(args);
  expect(error._tag).toBe("LocalCopyRefused");
  expect(error.hint).toStartWith("Read each local entry that a problem names with 'ari memory <id>'");
  return error.message;
}

async function gates(): Promise<GateResult[]> {
  return (JSON.parse((await ari(repo, ["check", "--json"])).stdout) as { gates: GateResult[] }).gates;
}

function recordOf(id: string): TaskRecord {
  return JSON.parse(repo.read(`.ari/tasks/${id}.json`)) as TaskRecord;
}

function hostCopy(where: string, id: string): string {
  return `${where} repeats a host name from the local entry ${id}; ${STAYS}`;
}

function signoffPack(gates: readonly string[]): string {
  const stage = ["  - name: build", "    instruction: Build it, then ask a person to sign off.", "    gates:"];
  return ["name: signoff", "description: Build it, then a person signs off", "stages:", ...stage, ...gates, ""].join(
    "\n",
  );
}

describe("proposals", () => {
  test("a sleep proposal whose entry shares a word run or whose scope names a local host is refused, also with --dry-run", async () => {
    const task = await seedProposalFixture(repo);
    const sentence = await localNote(SENTENCE);
    const host = await localNote(PRIVATE);
    const file = writeProposal(repo, {
      merges: [
        {
          entry: { kind: "fact", text: "Team rule: ask the platform team before you rotate the deploy keys." },
          replace: ["fact-a", "fact-b"],
        },
      ],
      promotions: [
        {
          entry: { kind: "fact", scope: ["hosts/db7.corp.internal/**"], text: "Notes about the hosts." },
          notes: [0],
          task,
        },
      ],
    });
    const before = memoryTree(repo);

    for (const extra of [[], ["--dry-run"]]) {
      const message = await failureOf(["memory", "--sleep", "--apply", file, ...extra]);
      expect(message).toContain(`merges[0].entry repeats words of the local entry ${sentence}; ${STAYS}`);
      expect(message).toContain(hostCopy("promotions[0].entry.scope", host));
    }
    expect(memoryTree(repo)).toEqual(before);
  });

  test("an import proposal whose committed entry repeats a local entry, or one the same proposal keeps local, is refused, also with --dry-run", async () => {
    turnAutoMemoryOff(repo);
    await repo.commitAll("settings");
    const shas = writeMemory(projectMemory(repo), {
      "MEMORY.md": "- [Cache](project_cache.md)\n",
      "feedback_keys.md": { body: "Ask the platform team before you rotate the deploy keys.", type: "feedback" },
      "project_cache.md": { body: "The build cache answers on cache9.corp.internal.", type: "project" },
      "project_point.md": { body: "Point the build cache at cache9.corp.internal.", type: "project" },
    });
    const sentence = await localNote(SENTENCE);
    const file = writeImportProposal(repo, {
      entries: [
        {
          from: [shas["project_cache.md"]],
          kind: "fact",
          local: true,
          text: "The build cache answers on cache9.corp.internal.",
        },
        {
          from: [shas["project_point.md"]],
          kind: "fact",
          local: false,
          text: "Point the build cache at cache9.corp.internal.",
        },
        {
          from: [shas["feedback_keys.md"]],
          kind: "constraint",
          local: false,
          text: "Always ask the platform team before you rotate the deploy keys.",
        },
      ],
      rejected: [shas["MEMORY.md"]],
      source: "claude",
    });
    const before = memoryTree(repo);

    for (const extra of [[], ["--dry-run"]]) {
      const message = await failureOf(["memory", "--import", "--apply", file, ...extra]);
      expect(message).toContain(`entries[1] repeats entries[0], which this proposal keeps local; ${STAYS}`);
      expect(message).toContain(`entries[2] repeats words of the local entry ${sentence}; ${STAYS}`);
    }
    expect(memoryTree(repo)).toEqual(before);
  });

  test("an entry the proposal keeps local exempts the runs that committed text holds, as an existing local entry does", async () => {
    turnAutoMemoryOff(repo);
    repo.write("AGENTS.md", `# Rules\n\n- ${CONVENTION}\n`);
    await repo.commitAll("settings and rules");
    const shas = writeMemory(projectMemory(repo), {
      "MEMORY.md": "- [Push](project_push.md)\n",
      "project_push.md": { body: "Remember the push rule.", type: "project" },
      "project_rule.md": { body: CONVENTION, type: "project" },
    });
    const file = writeImportProposal(repo, {
      entries: [
        {
          from: [shas["project_push.md"]],
          kind: "fact",
          local: true,
          text: `Remember to ${CONVENTION.toLowerCase().slice(0, -1)}, as agreed.`,
        },
        { from: [shas["project_rule.md"]], kind: "constraint", local: false, text: CONVENTION },
      ],
      rejected: [shas["MEMORY.md"]],
      source: "claude",
    });

    const result = await ari(repo, ["memory", "--import", "--apply", file, "--dry-run", "--json"]);
    expect(result.exitCode, result.stdout).toBe(0);
  });
});

describe("the design gate", () => {
  test("fails each near copy of an active or archived local entry with one detail, and passes a short entry inside the design", async () => {
    const created = await ariJson<{ id: string; contractPath: string }>(repo, [
      "task",
      "--new",
      "Add the thing",
      "--pack",
      "feature",
      "--scope",
      "src/**",
    ]);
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
    const local = await localNote(GATEWAY);
    await localNote("Short phrase here.");
    const path = `.ari/designs/${created.id}.md`;
    const artifact = async (context: string): Promise<GateResult | undefined> => {
      repo.write(path, designText("Add the thing", { "Acceptance criteria": FEATURE_CRITERIA, Context: context }));
      return (await gates()).find((gate) => gate.gate === "artifact");
    };
    const failed = { details: [`${path} repeats the text of the local entry ${local}; ${STAYS}`], ok: false };

    for (const context of [
      `We know that ${GATEWAY}`,
      "We know that the VPN gateway for staging answers on `gate.example.corp`.",
      "We know that the VPN gateway for staging answers on gate.example.corp",
      GATEWAY,
    ]) {
      expect(await artifact(context)).toMatchObject(failed);
    }
    expect(await artifact("Short phrase here. Nothing private.")).toMatchObject({ ok: true });
    await expectOk(repo, ["memory", local, "--archive"]);
    expect(await artifact(`We know that ${GATEWAY}`)).toMatchObject(failed);
  });

  test("a run of a committed convention that a local entry repeats is accepted", async () => {
    repo.write("AGENTS.md", "# Rules\n\n- Run the whole test suite before you push any change to the main branch.\n");
    addEntries(
      repo,
      entry({ id: "changelog-rule", text: "Write the changelog entry before you tag a release of any package." }),
    );
    await repo.commitAll("rules");
    await localNote("Remember to run the whole test suite before you push any change to the main branch, as agreed.");
    await localNote("Remember to write the changelog entry before you tag a release of any package, as agreed.");

    for (const text of [
      "Run the whole test suite before you push any change to the main branch.",
      "Always write the changelog entry before you tag a release of any package.",
    ]) {
      const added = await ariJson<{ target: string; entry: { text: string } }>(repo, ["note", "--global", text]);
      expect(added).toMatchObject({ entry: { text }, target: "knowledge" });
    }
  });
});

describe("changed .ari files in every stage", () => {
  test("in the implement stage the scope gate fails each changed design and knowledge entry that holds local text", async () => {
    const id = await startedTask(repo, { ...TASK, title: "Do the work" });
    const local = await localNote(PRIVATE);
    repo.write(`.ari/designs/${id}.md`, "# Design\n\nThe tests read from db7.corp.internal now.\n");
    repo.write(".ari/designs/other-task.md", "# Other\n\nIt moved to db7.corp.internal.\n");
    addEntries(repo, entry({ id: "hand-written", text: "The database is db7.corp.internal." }));

    const scope = (await gates()).find((gate) => gate.gate === "scope");
    expect(scope).toEqual({
      checks: [],
      details: [
        hostCopy(`.ari/designs/${id}.md`, local),
        hostCopy(".ari/designs/other-task.md", local),
        hostCopy(".ari/knowledge/hand-written.md", local),
      ],
      gate: "scope",
      ok: false,
      summary: "0 changed files inside the scope; 3 changed .ari or instruction files hold local text",
    } as GateResult);

    expect((await ari(repo, ["done", "--json"])).exitCode).toBe(1);
    const record = recordOf(id);
    expect(record.evidence).toEqual([]);
    expect(record.lastFailure?.gates.find((gate) => gate.gate === "scope")?.details[0]).toBe(
      hostCopy(`.ari/designs/${id}.md`, "<local id>"),
    );
    expect(repo.read(`.ari/tasks/${id}.json`)).not.toContain("local:");
  });

  test("a nested design file or one that is not Markdown that repeats a local entry fails ari done", async () => {
    const local = await localNote(PRIVATE);
    const id = await startedTask(repo, { ...TASK, title: "Change the app" });
    repo.write("src/app.txt", "v2\n");
    repo.write(`.ari/designs/${id}.md`, "# Design\n\nNothing private here.\n");
    repo.write(`.ari/designs/${id}/appendix.md`, `# Appendix\n\n${PRIVATE}.\n`);
    repo.write(`.ari/designs/${id}/notes.txt`, "Reach it on db7.corp.internal.\n");

    const done = await ariJson<Done>(repo, ["done"]);
    expect(done.outcome).toBe("failed");
    expect(done.gates.find((gate) => gate.gate === "scope")?.details).toEqual([
      `.ari/designs/${id}/appendix.md`,
      `.ari/designs/${id}/notes.txt`,
      `.ari/designs/${id}/appendix.md repeats the text of the local entry ${local}; ${STAYS}`,
      hostCopy(`.ari/designs/${id}/notes.txt`, local),
    ]);
    expect(recordOf(id).status).toBe("active");
  });

  test("a stage without a scope gate carries the problems on its artifact gate", async () => {
    const id = await startedTask(repo, { ...TASK, pack: "sdlc", title: "Design the work" });
    const local = await localNote(PRIVATE);
    repo.write(`.ari/designs/${id}.md`, `# Design\n\n${"A neutral paragraph about the design. ".repeat(10)}\n`);
    repo.write(".ari/designs/other-task.md", "# Other\n\nIt moved to db7.corp.internal.\n");

    const artifact = (await gates()).find((gate) => gate.gate === "artifact");
    expect(artifact?.ok).toBe(false);
    expect(artifact?.details).toEqual([hostCopy(".ari/designs/other-task.md", local)]);
    expect(artifact?.summary).toEndWith("; 1 changed .ari or instruction file holds local text");
  });

  test("a stage with neither a scope nor an artifact gate carries the problems on its first gate", async () => {
    await startedTask(repo, { ...TASK, pack: "spec-driven", title: "Specify the work" });
    const local = await localNote(PRIVATE);
    repo.write(".ari/designs/other-task.md", "# Other\n\nIt moved to db7.corp.internal.\n");

    const [first] = await gates();
    expect(first?.gate).toBe("criteria");
    expect(first?.ok).toBe(false);
    expect(first?.details).toContain(hostCopy(".ari/designs/other-task.md", local));
    expect(first?.summary).toEndWith("; 1 changed .ari or instruction file holds local text");
  });

  test("a stage of approval gates fails on the problems as a verdict, before and after the approval", async () => {
    repo.write(".ari/packs/signoff.yaml", signoffPack(["      - { kind: approval }"]));
    await repo.commitAll("pack");
    const id = await startedTask(repo, { ...TASK, pack: "signoff", title: "Sign off a change" });
    const local = await localNote(PRIVATE);
    repo.write(`.ari/designs/${id}.md`, "# Notes\n\nThe tests read from db7.corp.internal now.\n");

    const waiting = await ariJson<Done>(repo, ["done"]);
    expect(waiting.outcome).toBe("failed");
    expect(waiting.gates[0]?.details).toEqual([hostCopy(`.ari/designs/${id}.md`, local)]);
    expect((await ari(repo, ["next"])).stdout).not.toContain("waits for a person");

    await expectOk(repo, ["approve", id]);
    const approved = await ariJson<Done>(repo, ["done"]);
    expect(approved.outcome).toBe("failed");
    expect(approved.gates[0]?.summary).toEndWith("; 1 changed .ari or instruction file holds local text");

    repo.write(`.ari/designs/${id}.md`, "# Notes\n\nThe tests read from the staging database now.\n");
    const fixed = await ariJson<Done>(repo, ["done"]);
    expect(fixed.outcome).toBe("waiting");
    expect(fixed.gates[0]?.details).toEqual([]);
  });

  test("a stage that opens with an approval carries the problems on its first other gate", async () => {
    repo.write(".ari/packs/signoff.yaml", signoffPack(["      - { kind: approval }", "      - { kind: criteria }"]));
    await repo.commitAll("pack");
    await startedTask(repo, { ...TASK, pack: "signoff", title: "Sign off a change" });
    const local = await localNote(PRIVATE);
    repo.write(".ari/designs/other-task.md", "# Other\n\nIt moved to db7.corp.internal.\n");

    const [approval, criteria] = await gates();
    expect(approval?.details).not.toContain(hostCopy(".ari/designs/other-task.md", local));
    expect(criteria?.ok).toBe(false);
    expect(criteria?.details).toContain(hostCopy(".ari/designs/other-task.md", local));
  });

  test("AGENTS.md and knowledge committed during the task are checked and exempt nothing until the task is done", async () => {
    repo.write("AGENTS.md", "# Agents\n");
    await repo.commitAll("agents");
    await startedTask(repo, { ...TASK, scope: ["src/**", "AGENTS.md"], title: "Edit the rules" });
    const local = await localNote(SENTENCE);
    repo.write("AGENTS.md", `# Agents\n\n- ${SENTENCE}.\n`);
    addEntries(repo, entry({ id: "deploy-keys", text: `${SENTENCE}.` }));
    await repo.commitAll("copy the sentence");

    expect(await failureOf(["note", `Remember: ${SENTENCE}`])).toBe(
      `The note repeats the local entry ${local}; ${STAYS}`,
    );
    const scope = (await gates()).find((gate) => gate.gate === "scope");
    expect(scope?.ok).toBe(false);
    expect(scope?.details).toContain(
      `.ari/knowledge/deploy-keys.md repeats the text of the local entry ${local}; ${STAYS}`,
    );
    expect(scope?.details).toContain(`AGENTS.md repeats the text of the local entry ${local}; ${STAYS}`);
    expect(scope?.summary).toEndWith("; 2 changed .ari or instruction files hold local text");
  });

  test("an edit to a file that held local text at the base reports only the local text it adds", async () => {
    const rules = "# Agents\n\n- Integration tests run against ci-runner.acme.internal.\n";
    repo.write("AGENTS.md", rules);
    addEntries(repo, entry({ id: "ci-runner", text: "Integration tests run against ci-runner.acme.internal." }));
    await repo.commitAll("rules");
    const local = await localNote("ci-runner.acme.internal is flaky on Mondays; retry on build7.acme.internal");
    await startedTask(repo, { ...TASK, scope: ["src/**", "AGENTS.md", ".ari/knowledge/**"], title: "Edit the rules" });
    repo.write("AGENTS.md", `${rules}- Use two spaces for indentation.\n`);
    await expectOk(repo, ["memory", "ci-runner", "--archive"]);
    repo.write("src/app.txt", "v2\n");

    expect((await gates()).find((gate) => gate.gate === "scope")?.ok).toBe(true);

    repo.write("AGENTS.md", `${rules}- Retry a failed run on build7.acme.internal.\n`);
    const scope = (await gates()).find((gate) => gate.gate === "scope");
    expect(scope?.ok).toBe(false);
    expect(scope?.details).toEqual([hostCopy("AGENTS.md", local)]);
  });

  test("the check reads the committed texts once, however many changed knowledge entries it checks", async () => {
    const ids = Array.from({ length: MANY_ENTRIES }, (_, position) => `fact-${position}`);
    addEntries(repo, ...ids.map((id) => entry({ id, text: `The ${id} rule keeps the build tidy.` })));
    await repo.commitAll("knowledge");
    await localNote(PRIVATE);
    await startedTask(repo, { ...TASK, scope: ["src/**", ".ari/knowledge/**"], title: "Edit the knowledge" });

    const gitReads = async (edited: number): Promise<number> => {
      for (const id of ids.slice(0, edited)) {
        repo.write(`.ari/knowledge/${id}.md`, `${repo.read(`.ari/knowledge/${id}.md`)}Edited.\n`);
      }
      const trace = join(repo.parent, `git-trace-${edited}.log`);
      expect((await ari(repo, ["check", "--json"], { env: { GIT_TRACE: trace } })).exitCode).toBe(0);
      return readFileSync(trace, "utf8")
        .split("\n")
        .filter((line) => GIT_READS.some((command) => line.includes(command))).length;
    };
    const one = await gitReads(1);
    expect(one).toBeGreaterThan(0);
    expect(await gitReads(MANY_ENTRIES)).toBe(one);
  });

  test("a failing check that prints a local host shows it to the agent and records <local text>", async () => {
    const id = await startedTask(repo, {
      checks: { reach: { run: "cat src/out.txt && false" } },
      criteria: [{ checks: ["reach"], id: "AC-1", text: "It reaches the cache" }],
      scope: ["src/**"],
      title: "Reach the cache",
    });
    await localNote("The build cache answers on cache9.corp.internal.");

    const done = await ari(repo, ["done", "--json"]);
    expect(done.exitCode).toBe(1);
    expect(done.stdout).toContain("cannot reach cache9.corp.internal");
    const text = repo.read(`.ari/tasks/${id}.json`);
    expect(text).not.toContain("cache9");
    const checks = recordOf(id).lastFailure?.gates.find((gate) => gate.gate === "checks");
    expect(checks?.checks[0]?.outputTail).toContain("cannot reach <local text>");
  });
});

describe("contract text", () => {
  test("--ready, --start and approve --contract refuse a contract that holds a local host with LocalCopyRefused", async () => {
    const local = await localNote(PRIVATE);
    const problem = hostCopy("the contract", local);
    const withHost = (title: string): string =>
      contractText({ ...TASK, title }).replace(
        "A task used by the Ariadne service tests.",
        "The tests reach db7.corp.internal.",
      );

    const draft = await ariJson<{ id: string; contractPath: string }>(repo, ["task", "--new", "Reach the database"]);
    repo.write(draft.contractPath, withHost("Reach the database"));
    await repo.commitAll("draft");
    for (const mode of ["--ready", "--start"]) {
      expect(await contractRefusal(["task", draft.id, mode])).toContain(problem);
    }
    expect(recordOf(draft.id).status).toBe("draft");

    const ready = await ariJson<{ id: string; contractPath: string }>(repo, ["task", "--new", "Prepare the database"]);
    repo.write(ready.contractPath, contractText({ ...TASK, title: "Prepare the database" }));
    await repo.commitAll("ready");
    await expectOk(repo, ["task", ready.id, "--ready"]);
    repo.write(ready.contractPath, withHost("Prepare the database"));
    expect(await contractRefusal(["task", ready.id, "--start"])).toContain(problem);
    expect(recordOf(ready.id).status).toBe("ready");
    repo.write(ready.contractPath, contractText({ ...TASK, title: "Prepare the database" }));

    const started = await startedTask(repo, { ...TASK, title: "Use the database" });
    repo.write(`.ari/tasks/${started}.md`, withHost("Use the database"));
    expect(await contractRefusal(["approve", started, "--contract", "--reason", "Widen the checks"])).toContain(
      problem,
    );
    expect(recordOf(started).history.map((event) => event.type)).not.toContain("amended");
  });
});

describe("a reviewer's escalation", () => {
  test("is recorded with the local host withheld while ari done prints it", async () => {
    const { id } = await reviewedTask(repo);
    repo.write("src/feature.txt", "done\n");
    await localNote(PRIVATE);
    reviewerBehaviour(
      repo,
      `echo '{"verdict":"escalate","question":"Should the tests use db7.corp.internal?","findings":[]}'`,
    );

    const done = await ari(repo, ["done", "--json"]);
    expect(done.exitCode).toBe(1);
    expect(done.stdout).toContain("db7.corp.internal");
    const record = JSON.parse(repo.read(`.ari/tasks/${id}.json`)) as Blocked;
    expect(record).toMatchObject({
      question: "The reviewer asks: Should the tests use <local text>?",
      status: "blocked",
    });
    expect(repo.read(`.ari/tasks/${id}.json`)).not.toMatch(LOCAL_HOST_LABEL);
  });
});
