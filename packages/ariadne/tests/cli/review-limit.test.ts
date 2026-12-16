import { describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { GateResult } from "../../src/domain/types";
import { argusReport, fakeArgus } from "../helpers/argus";
import { type AriResult, ari, ariJson } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { UNTRUSTED } from "../helpers/review";
import {
  type ConfigObject,
  editConfig,
  featureContract,
  featureTask,
  PASS_VERDICT,
  REVIEWED_PACK,
  REVIEWER_SCRIPT,
  record,
  reviewedTask,
  reviewerBehaviour,
  standInReviewer,
} from "../helpers/run";
import { basicContract, queueAgent, readyTasks, runAll, taskOf, WRITE_OWN_FILE } from "../helpers/run-queue";

type CheckReport = { ok: boolean; contractChanged: boolean; gatesChanged: boolean; gates: GateResult[] };
type DoneReport = { outcome: string; attempts: number; gates: GateResult[] };
type ReviewReport = { ok: boolean; timedOut: boolean; verdict: string | null; problems: string[] };
type ArgusReviewReport = ReviewReport & { argus?: { used: boolean; warnings: string[] } };
type ErrorReport = { error: { _tag: string; message: string } };

const PACKAGE = join(import.meta.dir, "..", "..");
const SHORT_CHECK_SECONDS = 1;
const LONG_REVIEW_SECONDS = 30;
const OUTLASTS_CHECK_SECONDS = 3;
const SLOW_PASS = `sleep 2; echo '${PASS_VERDICT}'`;
const TOO_SLOW_PASS = `sleep 5; echo '${PASS_VERDICT}'`;
const TIMED_OUT_REVIEW = /^review should pass but timed out after \d+ ms$/;
const TIMED_OUT_AGENT = "the review agent did not finish within 1 seconds";
const LIMITED_PACK = [
  "name: limited",
  "description: Checks, a command gate and an agent review under their own limits",
  "stages:",
  "  - name: implement",
  "    instruction: Implement and let the reviewer look.",
  "    gates:",
  "      - { kind: checks, select: all, expect: pass }",
  "      - { kind: command, run: sleep 2 }",
  "      - { kind: review }",
  "      - { kind: scope }",
  "",
].join("\n");

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function limitLine(seconds: number | string, source: string): string {
  return `the review limit of ${seconds} seconds comes from ${source}; ask a person to raise review.timeoutSeconds in .ari/config.json, which changes neither the frozen gates of started tasks nor the trust record`;
}

function setLimits(limits: { check?: number; review?: number; agent?: number }): void {
  editConfig(repo, (config: ConfigObject) => {
    if (limits.check !== undefined) config.checkTimeoutSeconds = limits.check;
    if (limits.review !== undefined) {
      config.review = { ...(config.review as Record<string, unknown>), timeoutSeconds: limits.review };
    }
    const critic = config.agents?.critic as Record<string, unknown> | undefined;
    if (limits.agent !== undefined && critic !== undefined) critic.timeoutSeconds = limits.agent;
  });
}

function gateOf(report: CheckReport | DoneReport, kind: GateResult["gate"]): GateResult {
  const found = report.gates.find((gate) => gate.gate === kind);
  if (found === undefined) throw new Error(`the report has no ${kind} gate: ${JSON.stringify(report)}`);
  return found;
}

async function stageReport<Report>(
  command: "check" | "done",
  env: Record<string, string> = {},
): Promise<AriResult & { report: Report }> {
  const result = await ari(repo, [command, "--json"], { env });
  if (result.stdout.length === 0) throw new Error(`ari ${command} printed nothing: ${result.stderr}`);
  const report = JSON.parse(result.stdout) as Report | ErrorReport;
  if (typeof report === "object" && report !== null && "error" in report) {
    throw new Error(`ari ${command} failed with ${report.error._tag}: ${report.error.message}`);
  }
  return { ...result, report };
}

function check(env: Record<string, string> = {}): Promise<AriResult & { report: CheckReport }> {
  return stageReport<CheckReport>("check", env);
}

function done(): Promise<AriResult & { report: DoneReport }> {
  return stageReport<DoneReport>("done");
}

async function reviewedFeature(options: { reviewer?: Record<string, unknown> } = {}): Promise<string> {
  const { id } = await reviewedTask(repo, options);
  repo.write("src/feature.txt", "done\n");
  return id;
}

async function commandReviewedFeature(command: string): Promise<string> {
  repo.write(".ari/packs/reviewed.yaml", REVIEWED_PACK);
  editConfig(repo, (config) => {
    config.review = { command };
  });
  await repo.commitAll("reviewed by a command");
  const id = await featureTask(repo, featureContract({ pack: "reviewed" }), { start: true });
  repo.write("src/feature.txt", "done\n");
  return id;
}

function documentation(path: string): string {
  return readFileSync(join(PACKAGE, path), "utf8");
}

function section(text: string, heading: string): string {
  const start = text.indexOf(`\n${heading}\n`);
  if (start === -1) throw new Error(`no section ${heading}`);
  const level = heading.slice(0, heading.indexOf(" ") + 1);
  const end = text.indexOf(`\n${level}`, start + heading.length + 1);
  return text.slice(start, end === -1 ? undefined : end);
}

function paragraph(text: string, opening: string): string {
  const start = text.indexOf(`\n${opening}`);
  if (start === -1) throw new Error(`no paragraph opens with ${opening}`);
  const end = text.indexOf("\n\n", start + 1);
  return text.slice(start, end === -1 ? undefined : end);
}

describe("a review that outlasts checkTimeoutSeconds", () => {
  test("passes the review gate and ari review within the review limit", async () => {
    await reviewedFeature();
    setLimits({ check: SHORT_CHECK_SECONDS });
    reviewerBehaviour(repo, SLOW_PASS);

    const { report } = await check();
    const reviewed = await ariJson<ReviewReport>(repo, ["review", "--agent", "critic"]);

    expect(gateOf(report, "review")).toMatchObject({ ok: true, summary: "the review agent critic passed the change" });
    expect(reviewed).toMatchObject({ ok: true, problems: [], timedOut: false, verdict: "pass" });
  });

  test("passes when review.timeoutSeconds outlasts the reviewer's own shorter timeoutSeconds", async () => {
    await reviewedFeature({ reviewer: { timeoutSeconds: 1 } });
    setLimits({ review: LONG_REVIEW_SECONDS });
    reviewerBehaviour(repo, SLOW_PASS);

    const { report } = await check();

    expect(report.gatesChanged).toBe(false);
    expect(gateOf(report, "review")).toMatchObject({ ok: true, summary: "the review agent critic passed the change" });
  });

  test("leaves contract checks and command gates on checkTimeoutSeconds in the same ari check", async () => {
    repo.write(".ari/packs/limited.yaml", LIMITED_PACK);
    standInReviewer(repo, `. '${join(repo.parent, REVIEWER_SCRIPT)}'`);
    reviewerBehaviour(repo, SLOW_PASS);
    await repo.commitAll("limited pack");
    await featureTask(repo, featureContract({ checks: { feature: { run: "sleep 2" } }, pack: "limited" }), {
      start: true,
    });
    repo.write("src/feature.txt", "done\n");
    setLimits({ check: SHORT_CHECK_SECONDS, review: LONG_REVIEW_SECONDS });

    const { report } = await check();

    expect(gateOf(report, "checks").ok).toBe(false);
    expect(gateOf(report, "checks").checks).toEqual([expect.objectContaining({ name: "feature", timedOut: true })]);
    expect(gateOf(report, "command").ok).toBe(false);
    expect(gateOf(report, "command").checks).toEqual([expect.objectContaining({ timedOut: true })]);
    expect(gateOf(report, "review")).toMatchObject({ ok: true, summary: "the review agent critic passed the change" });
  });

  test("leaves argus without a timeoutSeconds of its own on checkTimeoutSeconds", async () => {
    await reviewedFeature();
    const argus = fakeArgus(repo.parent);
    const argusConfig = join(repo.parent, "argus-config.json");
    writeFileSync(argusConfig, "{}\n");
    argus.respond(argusReport(repo.root, [{ path: "src/feature.txt" }]));
    argus.hook(`sleep ${OUTLASTS_CHECK_SECONDS}`);
    editConfig(repo, (config) => {
      config.review = {
        ...(config.review as Record<string, unknown>),
        argus: { command: [argus.command], config: argusConfig },
      };
    });
    setLimits({ check: SHORT_CHECK_SECONDS, review: LONG_REVIEW_SECONDS });

    const reviewed = await ariJson<ArgusReviewReport>(repo, ["review"]);

    expect(reviewed).toMatchObject({ argus: { used: false }, ok: true, verdict: "pass" });
    expect(reviewed.argus?.warnings).toEqual([
      expect.stringContaining(`argus did not finish within ${SHORT_CHECK_SECONDS} seconds`),
    ]);
  });

  test("leaves run.setup on checkTimeoutSeconds", async () => {
    queueAgent(repo, WRITE_OWN_FILE);
    editConfig(repo, (config) => {
      config.run = { setup: [["sleep", String(OUTLASTS_CHECK_SECONDS)]] };
    });
    setLimits({ check: SHORT_CHECK_SECONDS, review: LONG_REVIEW_SECONDS });
    await repo.commitAll("agent and a slow setup");
    await readyTasks(repo, [basicContract("a")]);

    const { report } = await runAll(repo);

    expect(taskOf(report, "a").outcome).toBe("skipped");
    expect(taskOf(report, "a").reason).toContain(
      `run.setup[0] (sleep ${OUTLASTS_CHECK_SECONDS}) did not finish within ${SHORT_CHECK_SECONDS} seconds`,
    );
  });
});

describe("a review agent that runs past its limit", () => {
  test("gives no verdict, names review.timeoutSeconds and spends no attempt", async () => {
    const id = await reviewedFeature();
    setLimits({ review: 1 });
    reviewerBehaviour(repo, TOO_SLOW_PASS);
    const before = repo.read(`.ari/tasks/${id}.json`);

    const { exitCode, report } = await done();
    const reviewed = await ari(repo, ["review", "--json"]);

    expect(exitCode).toBe(1);
    expect(report).toMatchObject({ attempts: 0, outcome: "unavailable" });
    const review = gateOf(report, "review");
    expect(review).toMatchObject({ ok: false, summary: "the review agent critic gave no verdict" });
    expect(review.details.slice(0, 2)).toEqual([TIMED_OUT_AGENT, limitLine(1, "review.timeoutSeconds")]);
    expect(record(repo, id).attempts).toBe(0);
    expect(repo.read(`.ari/tasks/${id}.json`)).toBe(before);
    expect(reviewed.exitCode).toBe(1);
    const problems = JSON.parse(reviewed.stdout) as ReviewReport;
    expect(problems).toMatchObject({ ok: false, timedOut: true });
    expect(problems.problems.slice(0, 2)).toEqual([TIMED_OUT_AGENT, limitLine(1, "review.timeoutSeconds")]);
  });

  test("names agents.<name>.timeoutSeconds when the reviewer's own limit stopped it", async () => {
    await reviewedFeature({ reviewer: { timeoutSeconds: 1 } });
    reviewerBehaviour(repo, TOO_SLOW_PASS);

    const { report } = await check();

    const review = gateOf(report, "review");
    expect(review).toMatchObject({ ok: false, summary: "the review agent critic gave no verdict" });
    expect(review.details.slice(0, 2)).toEqual([TIMED_OUT_AGENT, limitLine(1, "agents.critic.timeoutSeconds")]);
  });
});

describe("review.command", () => {
  test("passes beyond checkTimeoutSeconds and fails past review.timeoutSeconds as before, naming the limit", async () => {
    const id = await commandReviewedFeature("sleep 2");
    setLimits({ check: SHORT_CHECK_SECONDS });

    const passed = await check();

    expect(gateOf(passed.report, "review")).toMatchObject({ ok: true, summary: "the review command passed" });

    editConfig(repo, (config) => {
      delete config.checkTimeoutSeconds;
    });
    setLimits({ review: 1 });

    const { report } = await done();

    expect(report).toMatchObject({ attempts: 1, outcome: "failed" });
    const review = gateOf(report, "review");
    expect(review).toMatchObject({ ok: false, summary: "the review command failed" });
    expect(review.details).toHaveLength(2);
    expect(review.details[0]).toMatch(TIMED_OUT_REVIEW);
    expect(review.details[1]).toBe(limitLine(1, "review.timeoutSeconds"));
    expect(record(repo, id).attempts).toBe(1);
  });

  test("keeps the details of a review command that fails without a timeout", async () => {
    await commandReviewedFeature("exit 3");

    const { report } = await check();

    expect(gateOf(report, "review")).toMatchObject({
      details: ["review should pass but exited with 3"],
      ok: false,
      summary: "the review command failed",
    });
  });
});

describe("a started task whose configuration a person trusted", () => {
  test("accepts review.timeoutSeconds without a contract approval or a new trust grant", async () => {
    await reviewedFeature();
    const trusted = await ari(repo, ["approve", "--config", "--yes", "--json"], { env: UNTRUSTED });
    expect(trusted.exitCode).toBe(0);
    setLimits({ review: LONG_REVIEW_SECONDS });

    const { exitCode, report } = await check(UNTRUSTED);

    expect(exitCode).toBe(0);
    expect(report).toMatchObject({ contractChanged: false, gatesChanged: false, ok: true });
    expect(gateOf(report, "review")).toMatchObject({ ok: true, summary: "the review agent critic passed the change" });

    setLimits({ agent: LONG_REVIEW_SECONDS });
    const untrusted = await ari(repo, ["check", "--json"], { env: UNTRUSTED });
    const frozen = await check();

    expect(untrusted.exitCode).toBe(1);
    expect((JSON.parse(untrusted.stdout) as ErrorReport).error._tag).toBe("ConfigNotTrusted");
    expect(frozen.report.gatesChanged).toBe(true);
  });
});

describe("the documentation of review.timeoutSeconds", () => {
  const reference = documentation("docs/reference.md");
  const design = documentation("docs/design.md");
  const readme = documentation("README.md");
  const upgrade = /older ari rejects a configuration that holds [^.]*`review\.timeoutSeconds`[^.]*CI included/;
  const fallback =
    "without it a review agent takes its own `agents.<name>.timeoutSeconds`, else the larger of 1800 and `checkTimeoutSeconds`";
  const unpinned = "`testGlobs`, `checkTimeoutSeconds`, `review.timeoutSeconds`, `run.turnTimeoutSeconds` and the";

  test("describes the key, its default, its precedence, the hash and the upgrade in the reference", () => {
    const review = section(
      reference,
      "### `ari review [--agent <name>] [--model <model>] [--task <id>] [--argus | --no-argus] [--argus-verdicts | --no-argus-verdicts]` (JSON)",
    );

    expect(reference).not.toContain("A review defaults to `checkTimeoutSeconds`");
    expect(section(reference, "### Agent configuration")).toContain("`review.timeoutSeconds`");
    expect(review).toContain(
      "A review agent takes `review.timeoutSeconds`, else its own `agents.<name>.timeoutSeconds`, else the larger of 1800 and `checkTimeoutSeconds`",
    );
    expect(review).toContain(
      "`review.command` takes `review.timeoutSeconds`, else the larger of 1800 and `checkTimeoutSeconds`",
    );
    expect(review).toContain("outside the gates hash and the trust record");
    expect(review).toMatch(upgrade);
    expect(review).toContain(limitLine("<n>", "<key>"));
    expect(paragraph(reference, "A long task needs a higher `run.turnTimeoutSeconds`")).toContain(
      "`review.timeoutSeconds`",
    );
    const tuning = section(reference, "## Tuning ari to a repository");
    expect(tuning).toContain("`review.timeoutSeconds`");
    expect(tuning).toContain(fallback);
    expect(tuning).toContain("outside the gates hash and the trust record");
    expect(tuning).toMatch(upgrade);
    const pinned = paragraph(reference, "**What the record pins.**");
    expect(pinned).toContain(`${unpinned} other settings are outside it`);
    expect(pinned).not.toContain("the timeouts");
  });

  test("describes the limit, the hash and the run advice in the design", () => {
    expect(paragraph(design, "`ari done` first checks")).toContain("without `review.timeoutSeconds`");
    const agents = section(design, "### Review agents");
    expect(agents).toContain(
      "`review.timeoutSeconds`, else the agent's `timeoutSeconds`, else the larger of 1800 and `checkTimeoutSeconds`",
    );
    expect(agents).toContain(
      "`review.timeoutSeconds` is outside the gates hash and the trust digest, while the agent's `timeoutSeconds` is inside both",
    );
    expect(agents).not.toContain("The limit is outside");
    const run = paragraph(design, "`run` is optional");
    expect(run).toContain("`review.timeoutSeconds`");
    expect(run).toContain("outside the gates hash and the trust digest");
    const review = paragraph(design, "`review` takes either");
    expect(review).toContain("`timeoutSeconds`, the review's own time limit in seconds");
    expect(review).toMatch(/older ari rejects a configuration that holds it[^.]*CI included/);
    const pinned = paragraph(design, "- **What is pinned.**");
    expect(pinned).toContain(`${unpinned} remaining settings`);
    expect(pinned).not.toContain("the timeouts");
  });

  test("tells a reader of the README where a slow review's limit lives and what to upgrade", () => {
    expect(paragraph(readme, "`ari run` then drives a task")).toContain(
      "a timeout (after `review.timeoutSeconds`, else the review agent's own `agents.<name>.timeoutSeconds`, else the larger of 1800 seconds and `checkTimeoutSeconds`)",
    );
    const run = paragraph(readme, "A long task needs a higher `run.turnTimeoutSeconds`");
    expect(run).toContain("`review.timeoutSeconds`");
    expect(run).toContain(
      "Without it a review agent stops after its own `agents.<name>.timeoutSeconds` when that is set, else after the larger of 1800 seconds and `checkTimeoutSeconds`",
    );
    expect(run).toContain("it limits the review whenever `review.timeoutSeconds` is not set");
    expect(run).toContain("outside the gates hash and the trust record");
    expect(run).toMatch(upgrade);
    const tuning = section(readme, "## Tuning ari to a repository");
    expect(tuning).toContain("`review.timeoutSeconds`");
    expect(tuning).toContain(fallback);
    expect(tuning).toContain("outside the gates hash and the trust record");
    expect(tuning).toMatch(upgrade);
  });
});
