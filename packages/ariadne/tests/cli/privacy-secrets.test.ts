import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { blockTask } from "../../src/services/workflow";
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

type Failure = { error: { _tag: string; message: string; hint: string } };
type GateResult = { gate: string; ok: boolean; summary: string; details: string[] };
type CheckEvidence = { command: string; exitCode: number; outputSha256: string; outputTail: string };
type RecordedGate = GateResult & { checks: CheckEvidence[] };
type TaskRecord = {
  notes: unknown[];
  question: string | null;
  status: string;
  history: { type: string; detail: string | null }[];
  lastFailure: { gates: RecordedGate[] } | null;
};
type Blocked = { id: string; question: string; status: string; withheld?: string[] };

const part = (...pieces: string[]): string => pieces.join("");
const GITHUB_TOKEN = part("gh", "p_", "A".repeat(36));
const GOOGLE_KEY = part("AI", "za", "SyD-", "EXAMPLE".repeat(4), "123");
const SECRET_VALUE = part("Sup3r", "Secret", "Value");
const PRIVATE_HINT =
  "Keep host names, addresses and personal data in local knowledge with 'ari note --local', and keep tokens and credentials out of ari";
const PRIVATE_TAG = "PrivateDataRefused";
const PRIVATE_WARNING =
  "warning: the question held private data (a token or secret; a home directory path), so ari recorded <redacted KIND> or ~ in its place";
const LOCAL_HOST_TEXT = "The staging database answers on db7.corp.internal port 6432";
const FULL_WIDTH_OFFSET = 0xfee0;
const FULL_WIDTH_TOKEN = `${[..."ghp_"].map((char) => String.fromCharCode(char.charCodeAt(0) + FULL_WIDTH_OFFSET)).join("")}${"A".repeat(36)}`;
const KEY_LINE_CHARS = 64;
const LONG_KEY_LINES = 70;
const keyBody = (lines: number): string[] =>
  Array.from({ length: lines }, (_, line) =>
    Buffer.from(`fake-key-material-line-${line}-`.repeat(3)).toString("base64").slice(0, KEY_LINE_CHARS),
  );
const KEY_BODY = keyBody(3);
const KEY_LABEL = ["OPENSSH", "PRIVATE", "KEY-----"].join(" ");
const KEY_BLOCK = [`-----BEGIN ${KEY_LABEL}`, ...KEY_BODY, `-----END ${KEY_LABEL}`].join("\n");
const TASK = {
  checks: { works: { run: "true" } },
  criteria: [{ checks: ["works"], id: "AC-1", text: "Works" }],
  scope: ["src/**"],
  title: "Do the work",
};

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n", "src/app.txt": "v1\n" }));

function holds(where: string, what: string): string {
  return `${where} holds ${what}; it would be committed`;
}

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

async function refused(args: readonly string[], tag = PRIVATE_TAG): Promise<Failure["error"]> {
  const before = await world();
  const result = await ari(repo, [...args, "--json"]);
  expect(result.exitCode, `${args.join(" ")}: ${result.stderr}`).toBe(1);
  const { error } = JSON.parse(result.stdout) as Failure;
  expect(error._tag).toBe(tag);
  expect(await world()).toBe(before);
  return error;
}

async function failureOf(args: readonly string[]): Promise<string> {
  const result = await ari(repo, [...args, "--json"]);
  expect(result.exitCode, `${args.join(" ")}: ${result.stderr}`).toBe(1);
  return (JSON.parse(result.stdout) as Failure).error.message;
}

async function gates(): Promise<GateResult[]> {
  return (JSON.parse((await ari(repo, ["check", "--json"])).stdout) as { gates: GateResult[] }).gates;
}

function recordOf(id: string): TaskRecord {
  return JSON.parse(repo.read(`.ari/tasks/${id}.json`)) as TaskRecord;
}

async function featureTask(): Promise<string> {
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
  return created.id;
}

describe("the review's secret note", () => {
  test("note --global with a GitHub-shaped token exits 1 with PrivateDataRefused and writes nothing", async () => {
    const error = await refused(["note", "--global", `CI uses token=${GITHUB_TOKEN}`]);
    expect(error.message).toBe(holds("The entry", "a token or secret (line 1)"));
    expect(error.hint).toBe(PRIVATE_HINT);
    expect(error.message).not.toContain(GITHUB_TOKEN);
    expect(files(".ari/knowledge")).toEqual({});
    expect(await repo.git("status", "--porcelain", "--untracked-files=all")).toBe("");
  });
});

describe("every committed write refuses flagged text", () => {
  test("a task note with a phone number, and a global note whose scope names an internal host", async () => {
    const id = await startedTask(repo, TASK);

    expect((await refused(["note", "Call the on-call phone +44 20 7946 0958 first"])).message).toBe(
      holds("The note", "a phone number (line 1)"),
    );
    expect(
      (await refused(["note", "--global", "--scope", "hosts/cache9.corp.internal/**", "Notes about the hosts."]))
        .message,
    ).toBe(holds("The scope", "an internal host name (line 1)"));
    expect(recordOf(id).notes).toEqual([]);
  });

  test("approve --answer with URL credentials is refused: no decision entry and the task stays blocked", async () => {
    const id = await startedTask(repo, TASK);
    await expectOk(repo, ["task", id, "--block", "Which registry should CI use?"]);

    const error = await refused([
      "approve",
      id,
      "--answer",
      `Use https://deploy:${SECRET_VALUE}@registry.example.com/ for CI`,
    ]);
    expect(error.message).toBe(holds("The answer", "a token or secret (line 1)"));
    expect(recordOf(id).status).toBe("blocked");
    expect(files(".ari/knowledge")).toEqual({});
  });

  test("approve --contract --reason with a token is refused", async () => {
    const id = await startedTask(repo, TASK);

    const error = await refused(["approve", id, "--contract", "--reason", `Rotate to ${GITHUB_TOKEN}`]);
    expect(error.message).toBe(holds("The reason", "a token or secret (line 1)"));
    expect(recordOf(id).history.map((event) => event.type)).not.toContain("amended");
  });

  test("task --new refuses a token in the title or in a label before it picks an id", async () => {
    expect((await refused(["task", "--new", `Rotate ${GITHUB_TOKEN}`])).message).toBe(
      holds("The title", "a token or secret (line 1)"),
    );
    expect((await refused(["task", "--new", "Rotate the key", "--label", `infra,${GITHUB_TOKEN}`])).message).toBe(
      holds("The label", "a token or secret (line 1)"),
    );
    expect(files(".ari/tasks")).toEqual({});
    expect(files(".ari/designs")).toEqual({});
  });

  test("--ready and --start refuse a contract that holds a private address, with the tag and the listing", async () => {
    const draft = await ariJson<{ id: string; contractPath: string }>(repo, ["task", "--new", "Reach the box"]);
    const text = contractText({ ...TASK, title: "Reach the box" }).replace(
      "A task used by the Ariadne service tests.",
      "The tests reach 10.20.30.40.",
    );
    repo.write(draft.contractPath, text);
    await repo.commitAll("draft");
    const line = text.split("\n").indexOf("The tests reach 10.20.30.40.") + 1;

    for (const mode of ["--ready", "--start"]) {
      const error = await refused(["task", draft.id, mode]);
      expect(error.message).toBe(
        `The contract of "${draft.id}" has 1 problem(s):\n  - ${holds("the contract", `an IP address (line ${line})`)}`,
      );
      expect(error.hint).toStartWith(PRIVATE_HINT);
    }
    expect(recordOf(draft.id).status).toBe("draft");
  });

  test("a contract whose checks set development credentials starts, and one that sets a key-like value does not", async () => {
    const checks = {
      db: { run: "PGPASSWORD=postgres true" },
      jwt: { run: "JWT_SECRET=dev-secret-1 true" },
      unit: { run: "API_TOKEN=test-token-123 true" },
    };
    const id = await startedTask(repo, {
      ...TASK,
      checks,
      criteria: [{ checks: ["db", "jwt", "unit"], id: "AC-1", text: "Works" }],
      title: "Query the test database",
    });
    expect(recordOf(id).status).toBe("active");
    await expectOk(repo, ["check"]);

    const draft = await ariJson<{ id: string; contractPath: string }>(repo, ["task", "--new", "Query the real one"]);
    const keyed = { unit: { run: "API_TOKEN=test-9f8a7b6c5d4e3f2a1b true" } };
    repo.write(
      draft.contractPath,
      contractText({ ...TASK, checks: keyed, criteria: [{ checks: ["unit"], id: "AC-1", text: "Works" }] }),
    );
    await repo.commitAll("draft");
    const line =
      repo
        .read(draft.contractPath)
        .split("\n")
        .findIndex((text) => text.includes("API_TOKEN=")) + 1;
    expect((await refused(["task", draft.id, "--ready"])).message).toBe(
      `The contract of "${draft.id}" has 1 problem(s):\n  - ${holds("the contract", `a token or secret (line ${line})`)}`,
    );
  });

  test("approve --contract refuses an accepted change whose contract holds a private address, with the listing", async () => {
    const id = await startedTask(repo, TASK);
    const path = `.ari/tasks/${id}.md`;
    const text = repo.read(path).replace("A task used by the Ariadne service tests.", "The tests reach 10.20.30.40.");
    repo.write(path, text);
    const line = text.split("\n").indexOf("The tests reach 10.20.30.40.") + 1;

    const error = await refused(["approve", id, "--contract", "--reason", "Reach the box"]);
    expect(error.message).toBe(
      `The contract of "${id}" has 1 problem(s):\n  - ${holds("the contract", `an IP address (line ${line})`)}`,
    );
    expect(error.hint).toStartWith(PRIVATE_HINT);
    expect(recordOf(id).history.map((event) => event.type)).not.toContain("amended");
  });

  test("a text that holds both a local host and a token is refused as a local copy only", async () => {
    await ariJson(repo, ["note", "--local", LOCAL_HOST_TEXT]);

    const error = await refused(
      ["note", "--global", `db7.corp.internal uses token=${GITHUB_TOKEN}`],
      "LocalCopyRefused",
    );
    expect(error.message).not.toContain("would be committed");
  });
});

describe("proposals list the problem", () => {
  test("a sleep proposal whose merge entry holds a JSON password is refused, also with --dry-run and --force", async () => {
    await seedProposalFixture(repo);
    const file = writeProposal(repo, {
      merges: [
        {
          entry: { kind: "fact", text: `Bun installs use {"password": "${SECRET_VALUE}!"} on CI.` },
          replace: ["fact-a", "fact-b"],
        },
      ],
    });
    const before = memoryTree(repo);

    for (const extra of [[], ["--dry-run"], ["--force"]]) {
      const message = await failureOf(["memory", "--sleep", "--apply", file, ...extra]);
      expect(message).toContain(holds("merges[0].entry", "a token or secret (line 1)"));
      expect(message).not.toContain(SECRET_VALUE);
    }
    expect(memoryTree(repo)).toEqual(before);
  });

  test("a sleep proposal whose promotion holds a token is refused", async () => {
    const task = await seedProposalFixture(repo);
    const file = writeProposal(repo, {
      promotions: [{ entry: { kind: "gotcha", text: `Deploys read token=${GITHUB_TOKEN} today.` }, notes: [1], task }],
    });
    const before = memoryTree(repo);

    const message = await failureOf(["memory", "--sleep", "--apply", file]);
    expect(message).toContain(holds("promotions[0].entry", "a token or secret (line 1)"));
    expect(message).not.toContain(GITHUB_TOKEN);
    expect(memoryTree(repo)).toEqual(before);
  });

  test("an import proposal lists a committed entry's scope that holds a host or a token, and a folded token in its text", async () => {
    turnAutoMemoryOff(repo);
    await repo.commitAll("settings");
    const shas = writeMemory(projectMemory(repo), {
      "MEMORY.md": "- [Hosts](project_hosts.md)\n",
      "project_hosts.md": { body: "Notes about the hosts live here.", type: "project" },
    });
    const from = [shas["project_hosts.md"]];
    const file = writeImportProposal(repo, {
      entries: [
        { from, kind: "fact", local: false, scope: ["hosts/db7.corp.internal/**"], text: "Notes about the hosts." },
        { from, kind: "fact", local: false, scope: [`ci/${GITHUB_TOKEN}/**`], text: "Notes about the CI." },
        { from, kind: "fact", local: false, text: `CI uses ${FULL_WIDTH_TOKEN} for the hosts.` },
      ],
      rejected: [shas["MEMORY.md"]],
      source: "claude",
    });
    const before = memoryTree(repo);

    const message = await failureOf(["memory", "--import", "--apply", file]);
    expect(message).toContain(
      'entries[0].scope[0] would be committed, but it holds an internal host name; set "local": true or rewrite it',
    );
    expect(message).toContain(
      'entries[1].scope[0] would be committed, but it holds a token or secret; set "local": true or rewrite it',
    );
    expect(message).toContain(
      'entries[2] would be committed, but its text holds a token or secret (line 1); set "local": true or rewrite it',
    );
    expect(message).not.toContain(GITHUB_TOKEN);
    expect(memoryTree(repo)).toEqual(before);
  });

  test("an import proposal whose committed entry holds a phone number is listed in the import's wording", async () => {
    turnAutoMemoryOff(repo);
    await repo.commitAll("settings");
    const shas = writeMemory(projectMemory(repo), {
      "MEMORY.md": "- [Phone](project_phone.md)\n",
      "project_phone.md": { body: "Call the on-call phone +44 20 7946 0958 first.", type: "project" },
    });
    const file = writeImportProposal(repo, {
      entries: [
        {
          from: [shas["project_phone.md"]],
          kind: "fact",
          local: false,
          text: "Call the on-call phone +44 20 7946 0958 first.",
        },
      ],
      rejected: [shas["MEMORY.md"]],
      source: "claude",
    });
    const before = memoryTree(repo);

    const message = await failureOf(["memory", "--import", "--apply", file]);
    expect(message).toContain(
      'entries[0] would be committed, but its text holds a phone number (line 1); set "local": true or rewrite it',
    );
    expect(memoryTree(repo)).toEqual(before);
  });
});

describe("gates", () => {
  test("the design gate fails a design with a Google API key with one detail, and passes code members, remotes and service users", async () => {
    const id = await featureTask();
    const path = `.ari/designs/${id}.md`;
    const artifact = async (context: string): Promise<GateResult | undefined> => {
      repo.write(path, designText("Add the thing", { "Acceptance criteria": FEATURE_CRITERIA, Context: context }));
      return (await gates()).find((gate) => gate.gate === "artifact");
    };

    const failed = await artifact(`The client calls the API with ${GOOGLE_KEY} today.`);
    const line =
      repo
        .read(path)
        .split("\n")
        .findIndex((text) => text.includes("The client calls")) + 1;
    expect(failed).toMatchObject({ details: [holds(path, `a token or secret (line ${line})`)], ok: false });
    expect(JSON.stringify(failed)).not.toContain(GOOGLE_KEY);

    expect(
      await artifact(
        "`guard.local` and `context.local` hold the tier; clone `git@github.com:owner/repo.git` and run it in /home/node/app.",
      ),
    ).toMatchObject({ ok: true });
  });

  test("a design edited in the implement stage to hold a token fails the scope gate with the private-data summary", async () => {
    const id = await startedTask(repo, TASK);
    repo.write(`.ari/designs/${id}.md`, `# Design\n\nCI uses token=${GITHUB_TOKEN}.\n`);

    const scope = (await gates()).find((gate) => gate.gate === "scope");
    expect(scope).toEqual({
      checks: [],
      details: [holds(`.ari/designs/${id}.md`, "a token or secret (line 3)")],
      gate: "scope",
      ok: false,
      summary: "0 changed files inside the scope; 1 changed .ari or instruction file holds private data",
    } as GateResult);
  });

  test("a nested design file, a design that is not Markdown and a linked one fail the scope gate", async () => {
    const id = await startedTask(repo, TASK);
    repo.write("src/app.txt", "v2\n");
    repo.write(`.ari/designs/${id}/notes.md`, `# Notes\n\nCI uses token=${GITHUB_TOKEN}.\n`);
    repo.write(`.ari/designs/${id}.txt`, "Ask someone@acme-corp.io first.\n");
    repo.write(`.ari/designs/${id}/deep/plan.MD`, "The box answers on 10.20.30.40.\n");
    symlinkSync("/Users/alice/notes/plan.md", join(repo.root, ".ari", "designs", `${id}-link`));

    const scope = (await gates()).find((gate) => gate.gate === "scope");
    expect(scope).toEqual({
      checks: [],
      details: [
        `.ari/designs/${id}-link`,
        `.ari/designs/${id}.txt`,
        `.ari/designs/${id}/deep/plan.MD`,
        `.ari/designs/${id}/notes.md`,
        holds(`.ari/designs/${id}-link`, "a home directory path (line 1)"),
        holds(`.ari/designs/${id}.txt`, "an e-mail address (line 1)"),
        holds(`.ari/designs/${id}/deep/plan.MD`, "an IP address (line 1)"),
        holds(`.ari/designs/${id}/notes.md`, "a token or secret (line 3)"),
      ],
      gate: "scope",
      ok: false,
      summary: "4 of 5 changed files outside the scope; 4 changed .ari or instruction files hold private data",
    } as GateResult);
  });

  test("a structured design that is a symbolic link fails the stage over the home path its link text commits", async () => {
    const id = await featureTask();
    const notes = join(repo.parent, "home", "alice", "notes");
    const target = join(notes, "design.md");
    mkdirSync(notes, { recursive: true });
    writeFileSync(target, designText("Add the thing", { "Acceptance criteria": FEATURE_CRITERIA }));
    const design = join(repo.root, ".ari", "designs", `${id}.md`);
    rmSync(design, { force: true });
    symlinkSync(target, design);

    const found = await gates();

    expect(found.find((gate) => gate.gate === "artifact")).toMatchObject({ ok: true });
    expect(found.find((gate) => gate.gate === "scope")).toMatchObject({
      details: [holds(`.ari/designs/${id}.md`, "a home directory path (line 1)")],
      ok: false,
      summary: "0 changed files inside the scope; 1 changed .ari or instruction file holds private data",
    });
  });

  test("an edit to a file that held flagged text at the base reports only the flagged lines it adds", async () => {
    addEntries(repo, entry({ id: "old-box", text: "The old box answered on 10.20.30.40." }));
    await repo.commitAll("knowledge");
    await startedTask(repo, { ...TASK, scope: ["src/**", ".ari/knowledge/**"], title: "Edit the knowledge" });
    const path = ".ari/knowledge/old-box.md";

    repo.write(path, `${repo.read(path)}It was retired.\n`);
    expect((await gates()).find((gate) => gate.gate === "scope")).toMatchObject({ details: [], ok: true });

    repo.write(path, `${repo.read(path)}Its successor answers on 10.20.30.41.\n`);
    const line = repo.read(path).split("\n").indexOf("Its successor answers on 10.20.30.41.") + 1;
    expect((await gates()).find((gate) => gate.gate === "scope")).toMatchObject({
      details: [holds(path, `an IP address (line ${line})`)],
      ok: false,
    });
  });
});

describe("ari's own record text is redacted", () => {
  test("--block records the question with flagged matches redacted, reports the kinds and warns in text mode", async () => {
    const id = await startedTask(repo, TASK);
    const question = `Is token=${GITHUB_TOKEN} under /Users/alice/repo still valid?`;

    const blocked = await ariJson<Blocked>(repo, ["task", id, "--block", question]);
    expect(blocked.withheld).toEqual(["a token or secret", "a home directory path"]);
    expect(blocked.question).toBe("Is token=<redacted token> under ~/repo still valid?");
    expect(recordOf(id).question).toBe("Is token=<redacted token> under ~/repo still valid?");
    expect(recordOf(id).history.at(-1)?.detail).toBe("Is token=<redacted token> under ~/repo still valid?");
    expect(repo.read(`.ari/tasks/${id}.json`)).not.toContain(GITHUB_TOKEN);

    await expectOk(repo, ["approve", id, "--answer", "Use the fixture registry."]);
    const asked = await ari(repo, ["task", id, "--block", question]);
    expect(asked.exitCode, asked.stderr).toBe(0);
    expect(asked.stderr).toContain(PRIVATE_WARNING);
    expect(asked.stderr).not.toContain("held local knowledge");
  });

  test("a question that ari composes, as the run queue does, has its home path redacted", async () => {
    const id = await startedTask(repo, TASK);
    const composed = `Task "${id}" ended unavailable in 3 runs in a row (cannot start /Users/alice/bin/claude). Answer once the cause is fixed.`;

    const blocked = await blockTask(repo.root, id, composed);
    expect(blocked.record.question).toBe(
      `Task "${id}" ended unavailable in 3 runs in a row (cannot start ~/bin/claude). Answer once the cause is fixed.`,
    );
    expect(blocked.withheld).toEqual(["a home directory path"]);
  });

  test("a failing check that prints a token and a home path shows them to the agent and records them redacted", async () => {
    repo.write("src/out.txt", `token=${GITHUB_TOKEN} at /Users/alice/repo\n`);
    await repo.commitAll("output");
    const id = await startedTask(repo, {
      checks: { leak: { run: "cat src/out.txt && false" } },
      criteria: [{ checks: ["leak"], id: "AC-1", text: "It leaks" }],
      scope: ["src/**"],
      title: "Print the output",
    });

    const done = await ari(repo, ["done", "--json"]);
    expect(done.exitCode).toBe(1);
    expect(done.stdout).toContain(GITHUB_TOKEN);
    expect(done.stdout).toContain("/Users/alice/repo");
    const text = repo.read(`.ari/tasks/${id}.json`);
    expect(text).not.toContain(GITHUB_TOKEN);
    expect(text).not.toContain("/Users/alice");
    const checks = recordOf(id).lastFailure?.gates.find((gate) => gate.gate === "checks");
    expect(checks?.checks[0]).toMatchObject({ command: "cat src/out.txt && false", exitCode: 1 });
    expect(checks?.checks[0]?.outputTail).toContain("token=<redacted token> at ~/repo");
    expect(checks?.checks[0]?.outputSha256).toMatch(/^[0-9a-f]{64}$/);
  });

  test("a private key block in a failing check's output or a block question leaves no key line in the record", async () => {
    repo.write("src/key.txt", `${KEY_BLOCK}\n`);
    await repo.commitAll("key");
    const id = await startedTask(repo, {
      checks: { leak: { run: "cat src/key.txt && false" } },
      criteria: [{ checks: ["leak"], id: "AC-1", text: "It leaks" }],
      scope: ["src/**"],
      title: "Print the key",
    });

    expect((await ari(repo, ["done", "--json"])).exitCode).toBe(1);
    const checks = recordOf(id).lastFailure?.gates.find((gate) => gate.gate === "checks");
    expect(checks?.checks[0]?.outputTail).toContain("<redacted token>");

    const blocked = await ariJson<Blocked>(repo, [
      "task",
      id,
      "--block",
      `Is this deploy key still valid?\n${KEY_BLOCK}`,
    ]);
    expect(blocked.withheld).toEqual(["a token or secret"]);
    expect(blocked.question).toBe("Is this deploy key still valid?\n<redacted token>");
    const text = repo.read(`.ari/tasks/${id}.json`);
    for (const line of [...KEY_BODY, KEY_LABEL]) expect(text).not.toContain(line);
  });

  test("a failing check that prints an indented key whose BEGIN line falls outside the tail leaves no key line in the record", async () => {
    const body = keyBody(LONG_KEY_LINES);
    const values = ["tls:", "  key: |", `    -----BEGIN ${KEY_LABEL}`, ...body.map((line) => `    ${line}`)];
    repo.write("src/values.yaml", [...values, `    -----END ${KEY_LABEL}`, "  port: 443", ""].join("\n"));
    await repo.commitAll("values");
    const id = await startedTask(repo, {
      checks: { leak: { run: "cat src/values.yaml && false" } },
      criteria: [{ checks: ["leak"], id: "AC-1", text: "It leaks" }],
      scope: ["src/**"],
      title: "Print the values",
    });

    expect((await ari(repo, ["done", "--json"])).exitCode).toBe(1);
    const checks = recordOf(id).lastFailure?.gates.find((gate) => gate.gate === "checks");
    expect(checks?.checks[0]?.outputTail).toBe("    <redacted token>\n  port: 443");
    const text = repo.read(`.ari/tasks/${id}.json`);
    for (const line of body) expect(text).not.toContain(line);
  });

  test("a reviewer's escalated question is recorded redacted while ari done prints it", async () => {
    const { id } = await reviewedTask(repo);
    repo.write("src/feature.txt", "done\n");
    reviewerBehaviour(
      repo,
      `echo '{"verdict":"escalate","question":"Should CI use token=${GITHUB_TOKEN}?","findings":[]}'`,
    );

    const done = await ari(repo, ["done", "--json"]);
    expect(done.exitCode).toBe(1);
    expect(done.stdout).toContain(GITHUB_TOKEN);
    expect(recordOf(id)).toMatchObject({
      question: "The reviewer asks: Should CI use token=<redacted token>?",
      status: "blocked",
    });
    expect(repo.read(`.ari/tasks/${id}.json`)).not.toContain(GITHUB_TOKEN);
  });
});
