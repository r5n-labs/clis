import { expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { ReviewSnapshotStore } from "../../src/verification/ReviewSnapshotStore";
import { parseSubmission } from "../../src/verification/submission";
import { choiceQuestion, cli, fixture } from "../helpers";
import { ESCAPE, interactive } from "../terminal";

const RETIRED_WORDS = [
  /\bargus check\b/,
  /\bargus verify\b/,
  /\breport batch\b/,
  /\breport evidence\b/,
  /\breport html\b/,
  /--llm\b/,
  /\bshow, batch and export\b/,
];
const UNWRITABLE_MODE = 0o500;
const OWNER_MODE = 0o700;

async function reviewed() {
  const f = fixture();
  f.loaded.root = realpathSync(f.loaded.root);
  f.loaded.config.root = f.loaded.root;
  f.loaded.config.questions.methods = [
    choiceQuestion(
      "contract",
      "target",
      "Does it keep its contract?",
      { problem: "Candidate", okay: "Clear" },
      { flag: ["problem"] },
    ),
  ];
  f.write("example.gd", "func first():\n    return 1\n\nfunc second():\n    return 2\n");
  await f.evaluate();
  writeFileSync(f.loaded.path, JSON.stringify(f.loaded.config));
  const command = (...args: string[]) => cli(f.loaded.root, [...args, "--config", f.loaded.path]);
  const created = await command("report", "create");
  expect(created.code).toBe(0);
  const snapshots = new ReviewSnapshotStore(f.loaded);
  const report = snapshots.read();
  if (!report.snapshotId) throw new Error("Missing snapshot");
  return { ...f, command, created, snapshots, report, snapshotId: report.snapshotId };
}

function expectLiveCommands(text: string): void {
  for (const word of RETIRED_WORDS) expect(text).not.toMatch(word);
}

test("report show takes a review ID or an evidence ID and rejects an ID in neither namespace", async () => {
  const f = await reviewed();
  const [first] = f.report.results;
  if (!first) throw new Error("Missing review");
  const shown = await f.command("report", "show", first.reviewId, "--json");
  expect(shown.code).toBe(0);
  const check = JSON.parse(shown.stdout);
  expect(check.check).toMatchObject({ reviewId: first.reviewId, path: "example.gd" });
  const evidenceId = check.context.sourceId;
  const evidence = await f.command("report", "show", evidenceId, "--json");
  expect(evidence.code).toBe(0);
  expect(JSON.parse(evidence.stdout)).toMatchObject({ evidenceId, path: "example.gd" });
  expect(JSON.parse(evidence.stdout).source).toContain("func first");
  const unknown = await f.command("report", "show", "f".repeat(64), "--json");
  expect(unknown.code).toBe(1);
  expect(JSON.parse(unknown.stdout).error.message).toContain("Unknown review or evidence ID");
  expectLiveCommands(shown.stdout + shown.stderr + unknown.stdout + unknown.stderr);
});

test("report export prints every part, one numbered part, or a JSON list of parts", async () => {
  const f = await reviewed();
  const all = await f.command("report", "export");
  expect(all.code).toBe(0);
  const first = await f.command("report", "export", "1");
  expect(first.code).toBe(0);
  expect(first.stdout).toContain("part 1/1");
  expect(all.stdout.trimEnd()).toBe(first.stdout.trimEnd());
  const json = await f.command("report", "export", "--json");
  expect(JSON.parse(json.stdout)).toEqual({
    snapshotId: f.snapshotId,
    batches: 1,
    parts: [{ number: 1, text: first.stdout.trimEnd() }],
  });
  const missing = await f.command("report", "export", "2");
  expect(missing.code).toBe(1);
  expect((await f.command("report", "export", "0")).code).toBe(2);
  expectLiveCommands(all.stdout + all.stderr + missing.stdout + missing.stderr);
});

test("report export --html writes the viewer to a path or into the reports directory", async () => {
  const f = await reviewed();
  const path = join(f.directory, "viewer.html");
  const named = await f.command("report", "export", "--html", path, "--json");
  expect(named.code).toBe(0);
  const { verdictFile } = JSON.parse(named.stdout);
  expect(JSON.parse(named.stdout)).toEqual({ path, verdictFile });
  expect(verdictFile).toEndWith(".report-verdicts.json");
  expect(parseSubmission(JSON.parse(readFileSync(verdictFile, "utf8"))).verdicts).toHaveLength(f.report.results.length);
  expect(named.stderr).not.toContain("Verdict template");
  expect(readFileSync(path, "utf8")).toContain("argus-report-data");
  const defaulted = await f.command("report", "export", "--html", "--json");
  expect(defaulted.code).toBe(0);
  const saved = JSON.parse(defaulted.stdout).path;
  expect(saved).toStartWith(join(f.loaded.stateDir, "reports"));
  expect(saved).toEndWith(".html");
  expect(existsSync(saved)).toBe(true);
  for (const conflict of [["--queue", "context"], ["--include-verified"]]) {
    const result = await f.command("report", "export", "--html", ...conflict);
    expect(result.code).toBe(2);
    expect(result.stdout + result.stderr).toContain("--html writes every check");
  }
});

test("report export --html to an unwritable directory fails with its cause", async () => {
  const f = await reviewed();
  const locked = join(f.directory, "locked");
  mkdirSync(locked);
  chmodSync(locked, UNWRITABLE_MODE);
  try {
    const result = await f.command("report", "export", "--html", join(locked, "viewer.html"), "--json");
    expect(result.code).toBe(1);
    expect(JSON.parse(result.stdout).error.causes.length).toBeGreaterThan(0);
  } finally {
    chmodSync(locked, OWNER_MODE);
  }
});

test("report verify imports a file and needs one outside a terminal", async () => {
  const f = await reviewed();
  const templatePath = f.snapshots.saveTemplate(f.report);
  const template = parseSubmission(JSON.parse(readFileSync(templatePath, "utf8")));
  const [entry] = template.verdicts;
  if (!entry) throw new Error("Missing verdict");
  entry.verdict = "false_positive";
  entry.rationale = "The method returns the constant its name promises.";
  writeFileSync(templatePath, JSON.stringify(template));
  const imported = await f.command("report", "verify", templatePath, "--json");
  expect(imported.code).toBe(0);
  expect(JSON.parse(imported.stdout)).toEqual({ imported: 1, remaining: 1, uncertain: 0 });
  const missing = await f.command("report", "verify", "--json");
  expect(missing.code).toBe(2);
  expect(JSON.parse(missing.stdout).error.message).toContain("argus report verify <verdicts.json>");
});

test("report verify <file> asks for the Git base of change questions in a terminal", async () => {
  const f = await reviewed();
  const templatePath = f.snapshots.saveTemplate(f.report);
  const [question] = f.loaded.config.questions.methods;
  if (!question) throw new Error("Missing question");
  writeFileSync(
    f.loaded.path,
    JSON.stringify({
      ...f.loaded.config,
      questions: { ...f.loaded.config.questions, changes: [{ ...question, id: "change-contract" }] },
    }),
  );
  await interactive(
    f.loaded.root,
    ["report", "verify", templatePath, "--config", f.loaded.path],
    [{ prompt: "Git base revision for change questions", keys: [ESCAPE] }],
  );
  const direct = await f.command("report", "verify", templatePath, "--json");
  expect(direct.code).toBe(2);
  expect(JSON.parse(direct.stdout).error.message).toContain("Change questions require --base");
});

test("report create --include-verified saves the all-candidates template without --llm", async () => {
  const f = await reviewed();
  const included = await f.command("report", "create", "--include-verified");
  expect(included.code).toBe(0);
  const path = included.stderr.match(/^Verdict template: (.+)$/m)?.[1];
  if (!path) throw new Error("Missing verdict template");
  expect(path).toEndWith(".all-verdicts.json");
  expect(parseSubmission(JSON.parse(readFileSync(path, "utf8"))).verdicts).toHaveLength(f.report.results.length);
  expectLiveCommands(included.stdout + included.stderr);
});

test("report create, list and run name only live commands", async () => {
  const f = await reviewed();
  expectLiveCommands(f.created.stdout + f.created.stderr);
  expect(f.created.stdout).toContain("argus report export 1");
  expect(f.created.stdout).toContain("argus report verify");
  const listed = await f.command("report", "list");
  expect(listed.code).toBe(0);
  expectLiveCommands(listed.stdout + listed.stderr);
  const run = await f.command("run");
  expect(run.code).toBe(0);
  expectLiveCommands(run.stdout + run.stderr);
  expect(run.stdout).toContain("argus report create");
});

test("the missing-index hint names report show and report export", async () => {
  const f = await reviewed();
  const index = readdirSync(join(f.loaded.stateDir, "reviews")).find((name) => name.endsWith(".index.json"));
  if (!index) throw new Error("Missing index");
  rmSync(join(f.loaded.stateDir, "reviews", index));
  f.write("example.gd", "func first():\n    return 3\n");
  const result = await f.command("report", "list", "--snapshot", f.snapshotId, "--json");
  expect(result.code).toBe(1);
  const { hint } = JSON.parse(result.stdout).error;
  expect(hint).toContain("argus report show");
  expect(hint).toContain("argus report export");
  expectLiveCommands(hint);
});
