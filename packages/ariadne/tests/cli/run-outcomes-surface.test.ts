import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ari, ariJson, expectOk } from "../helpers/cli";
import { createRepo, perTestRepo, seededRepo } from "../helpers/git-repo";
import { editConfig, featureContract, featureTask, featureWriter, standInAgent } from "../helpers/run";

type Help = { description: string };
type Trust = { sha256: string | null };

const PACKAGE = join(import.meta.dir, "..", "..");
const DOCS = ["README.md", "docs/reference.md", "docs/design.md"];
const NAMED = [
  "waiting",
  "unavailable",
  "escalate",
  "An unchanged tree keeps its verdict",
  "run.turnTimeoutSeconds",
  "run.retries",
  "run.retryDelaySeconds",
  "ARI_RUN",
];
const UNATTENDED_BLOCK = [
  "This run is unattended: no person reads this session or answers questions in it.",
  `- Work only inside the scope of task "<id>". Under .ari/, edit only the task's design, and its contract only when the stage asks for it.`,
  `- If you need a decision, or a contract change that the stage does not ask for, run 'ari task <id> --block "<question>"' and stop.`,
  "- When the stage needs a person's approval, finish its work and stop; ari tells the person.",
  "- Never run 'ari approve', 'ari memory --restore' or 'ari uninstall'; they refuse during this run.",
  "- Do not push, merge, rebase or switch branches; ari handles the task's branch.",
  "- When the stage's work is complete, stop. Ariadne then runs 'ari done' and sends you any failures.",
].join("\n");
const INVALID: [string, Record<string, unknown>, string][] = [
  ["a zero turn limit", { turnTimeoutSeconds: 0 }, "run.turnTimeoutSeconds"],
  ["negative retries", { retries: -1 }, "run.retries"],
  ["too many retries", { retries: 11 }, "run.retries"],
  ["a fractional retry delay", { retryDelaySeconds: 1.5 }, "run.retryDelaySeconds"],
  ["an unknown key", { extra: 1 }, "run"],
];
const RUN_KEYS = { retries: 1, retryDelaySeconds: 5, turnTimeoutSeconds: 900 };

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

async function trustDigest(): Promise<string | null> {
  const shown = await ari(repo, ["approve", "--config", "--json"], { env: { ARI_TRUST_CONFIG: "0" } });
  return (JSON.parse(shown.stdout) as Trust).sha256;
}

describe("the run configuration", () => {
  test.each(INVALID)("rejects %s in ari done and ari doctor", async (_name, run, path) => {
    await featureTask(repo, featureContract({ pack: "basic" }), { start: true });
    editConfig(repo, (config) => {
      config.run = run;
    });

    const done = await ari(repo, ["done", "--json"]);
    const doctor = await ari(repo, ["doctor", "--json"]);

    expect(done.exitCode).toBe(1);
    expect(JSON.parse(done.stdout).error.message).toContain(path);
    const configuration = (
      JSON.parse(doctor.stdout) as { checks: { name: string; status: string; detail: string }[] }
    ).checks.find((check) => check.name === "configuration");
    expect(configuration?.status).toBe("fail");
    expect(configuration?.detail).toContain(path);
  });

  test("can be added to a started task without changing its frozen gates or the trust digest", async () => {
    standInAgent(repo, "true");
    await repo.commitAll("agent");
    const id = await featureTask(repo, featureContract({ pack: "basic" }), { start: true });
    const before = await trustDigest();
    expect(before).not.toBeNull();

    editConfig(repo, (config) => {
      config.run = RUN_KEYS;
    });
    repo.write("src/feature.txt", "done\n");

    expect(await trustDigest()).toBe(before);
    expect(await ariJson<{ outcome: string }>(repo, ["done"])).toMatchObject({ outcome: "done", task: id });
  });

  test("is not written by ari install", async () => {
    const fresh = await createRepo({ initialise: false });
    try {
      fresh.write("README.md", "# fixture\n");
      await fresh.commitAll("base");
      await expectOk(fresh, ["install"]);
      expect(Object.keys(JSON.parse(fresh.read(".ari/config.json")))).not.toContain("run");
    } finally {
      fresh.dispose();
    }
  });
});

describe("the outcomes in the command surface", () => {
  test("ari run and ari done describe the outcomes", async () => {
    const run = await ariJson<Help>(repo, ["run", "--help"]);
    const done = await ariJson<Help>(repo, ["done", "--help"]);

    for (const outcome of ["done", "blocked", "waiting", "unavailable"]) expect(run.description).toContain(outcome);
    expect(done.description).toContain("waiting for a person");
    expect(done.description).toContain("verdict");
    expect(done.description).toContain("spends no attempt");
  });

  test("ari run --task '' is a usage error", async () => {
    standInAgent(repo, featureWriter());

    expect((await ari(repo, ["run", "--task", "", "--json"])).exitCode).toBe(2);
  });

  test.each(DOCS)("%s names the outcomes, the escalate verdict, no reroll, the run keys and ARI_RUN", (path) => {
    const text = readFileSync(join(PACKAGE, path), "utf8");

    for (const name of NAMED) expect({ name, present: text.includes(name) }).toEqual({ name, present: true });
  });

  test("docs/reference.md holds the unattended block byte for byte", () => {
    expect(readFileSync(join(PACKAGE, "docs/reference.md"), "utf8")).toContain(UNATTENDED_BLOCK);
  });
});
