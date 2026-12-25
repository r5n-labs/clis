import { beforeEach, describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ari, ariJson, expectOk, startedTask } from "../helpers/cli";
import { createRepo, perTestRepo } from "../helpers/git-repo";
import { type ContractFields, contractText } from "../helpers/tasks";
import { inTerminal } from "../helpers/terminal";

type Revoked = { action: string; environment: boolean; root: string; repository: string | null };
type Report = {
  root: string;
  state: string;
  sha256: string;
  trustedSha256: string | null;
  trustedAt: string | null;
  commands: { source: string; command: string; environment: string | null }[];
  action: string;
  environment: boolean;
};
type Failure = { error: { _tag: string; message: string; hint: string } };

const UNTRUSTED = { env: { ARI_TRUST_CONFIG: "0" } };
const FEATURE = "src/feature.txt";
const REVIEWED_PACK = [
  "name: reviewed",
  "description: The review command judges the change",
  "stages:",
  "  - name: implement",
  "    instruction: Implement it.",
  "    gates:",
  "      - { kind: review }",
  "      - { kind: scope }",
  "",
].join("\n");
const GATED_PACK = REVIEWED_PACK.replace("name: reviewed", "name: gated").replace(
  "{ kind: review }",
  "{ kind: command, run: \"touch '__MARKER__'\" }",
);
const SIMPLE: ContractFields = {
  checks: { feature: { run: `test -f ${FEATURE}` } },
  criteria: [{ checks: ["feature"], id: "AC-1", text: "The feature file exists" }],
  scope: ["src/**"],
  title: "Add the feature",
};
const PROMPT = (root: string): string => `Trust these commands in ${root}?`;
const HIDDEN_CHARACTER = /(?![\t\n])[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
const HIDING = "echo a\r\u001b[2K\u202eb";
const HIDING_SHOWN = "echo a\\u000d\\u001b[2K\\u202eb";
const MODEL_RULE =
  "it starts with a letter or digit, holds only letters, digits and . _ - : / @ + = [ ] # and has at most 200 characters";

const repo = perTestRepo(() => createRepo({ initialise: false }));
let marker: string;

beforeEach(async () => {
  marker = join(repo.parent, "ran");
  repo.write("README.md", "# fixture\n");
  repo.write("src/app.txt", "v1\n");
  await repo.commitAll("base");
  await expectOk(repo, ["install"]);
});

function builder(): Record<string, unknown> {
  return { command: ["sh", "-c", `touch '${marker}'; mkdir -p src && touch ${FEATURE}`, "builder", "{prompt}"] };
}

function judge(): Record<string, unknown> {
  const verdict = '{"verdict":"pass","findings":[]}';
  return { command: ["sh", "-c", `touch '${marker}'; echo '${verdict}'`, "judge", "{prompt}"], roles: ["review"] };
}

function configure(extra: Record<string, unknown>): void {
  const config = JSON.parse(repo.read(".ari/config.json"));
  repo.write(".ari/config.json", JSON.stringify({ ...config, ...extra }, null, 2));
}

async function commit(message: string): Promise<void> {
  await repo.commitAll(message);
}

async function readiedTask(pack = "basic"): Promise<string> {
  const created = await ariJson<{ id: string; contractPath: string }>(repo, ["task", "--new", SIMPLE.title]);
  repo.write(created.contractPath, contractText({ ...SIMPLE, pack }));
  await commit("contract");
  await expectOk(repo, ["task", created.id, "--ready"]);
  return created.id;
}

async function failure(args: readonly string[], options = UNTRUSTED): Promise<Failure["error"]> {
  const result = await ari(repo, [...args, "--json"], options);
  expect(result.exitCode).toBe(1);
  return (JSON.parse(result.stdout) as Failure).error;
}

function expectRefusal(error: Failure["error"], fragment: string): void {
  expect(error._tag).toBe("ConfigNotTrusted");
  expect(error.message).toContain(fragment);
  expect(error.hint).toContain("ari approve --config");
  expect(error.hint).toContain("ARI_TRUST_CONFIG=1");
}

function records(): string[] {
  const directory = join(repo.parent, "home", ".ari", "trust");
  return existsSync(directory) ? readdirSync(directory).filter((name) => name.endsWith(".json")) : [];
}

describe("an untrusted configuration", () => {
  test("keeps ari run from starting a task or an agent", async () => {
    configure({ agents: { builder: builder() }, routing: { default: "builder" } });
    const id = await readiedTask();

    const error = await failure(["run"]);

    expectRefusal(error, "Cannot run an agent: nobody has trusted the commands in .ari on this machine");
    expect(existsSync(marker)).toBe(false);
    expect(JSON.parse(repo.read(`.ari/tasks/${id}.json`)).status).toBe("ready");
  });

  test("keeps ari review from starting a review agent", async () => {
    configure({ agents: { judge: judge() } });
    await commit("config");
    await startedTask(repo, SIMPLE);

    const error = await failure(["review", "--agent", "judge"]);

    expectRefusal(error, 'Cannot start the agent "judge"');
    expect(existsSync(marker)).toBe(false);
  });

  test("keeps the review gate from running review.command", async () => {
    repo.write(".ari/packs/reviewed.yaml", REVIEWED_PACK);
    configure({ review: { command: `touch '${marker}'` } });
    await commit("config");
    await startedTask(repo, { ...SIMPLE, pack: "reviewed" });

    expectRefusal(await failure(["check"]), "Cannot run review.command");
    expect(existsSync(marker)).toBe(false);
  });

  test("keeps a command gate of a project pack from running", async () => {
    repo.write(".ari/packs/gated.yaml", GATED_PACK.replace("__MARKER__", marker));
    await commit("pack");
    await startedTask(repo, { ...SIMPLE, pack: "gated" });

    expectRefusal(await failure(["check"]), "Cannot run a command gate of a project pack");
    expect(existsSync(marker)).toBe(false);
  });

  test("lets the first stage of a bugfix pass but keeps regression.setup from running, with no attempt recorded", async () => {
    configure({ regression: { setup: [`touch '${marker}'`] } });
    await commit("config");
    const id = await startedTask(repo, {
      checks: { probe: { expect: "regression", run: "exit 1" } },
      criteria: [{ checks: ["probe"], id: "AC-1", text: "The bug stays fixed" }],
      pack: "bugfix",
      scope: ["src/**"],
      title: "Fix the bug",
    });

    const reproduced = await ariJson<{ outcome: string; stage: string }>(repo, ["done"], UNTRUSTED);
    expect(reproduced).toMatchObject({ outcome: "advanced", stage: "reproduce" });
    const before = repo.read(`.ari/tasks/${id}.json`);

    expectRefusal(await failure(["done"]), "Cannot run regression.setup");
    expect(existsSync(marker)).toBe(false);
    expect(repo.read(`.ari/tasks/${id}.json`)).toBe(before);
  });

  test("answers ari check --json that needs the commands with the same refusal", async () => {
    repo.write(".ari/packs/reviewed.yaml", REVIEWED_PACK);
    configure({ review: { command: `touch '${marker}'` } });
    await commit("config");
    await startedTask(repo, { ...SIMPLE, pack: "reviewed" });

    expectRefusal(await failure(["check"]), "");
    expect(existsSync(marker)).toBe(false);
  });
});

describe("what an untrusted configuration does not block", () => {
  async function everything(): Promise<string> {
    repo.write(".ari/packs/gated.yaml", GATED_PACK.replace("__MARKER__", marker));
    configure({
      agents: { builder: builder(), judge: judge() },
      regression: { setup: [`touch '${marker}'`] },
      review: { command: `touch '${marker}'` },
      routing: { default: "builder" },
    });
    await commit("everything");
    return startedTask(repo, SIMPLE);
  }

  test("reads, ari check, ari verify and the git hook commands", async () => {
    const id = await everything();
    repo.write(FEATURE, "done\n");
    const read = (args: string[]): Promise<number> => ari(repo, args, UNTRUSTED).then((result) => result.exitCode);

    expect(await read(["next"])).toBe(0);
    expect(await read(["task"])).toBe(0);
    expect(await read(["task", id])).toBe(0);
    expect(await read(["context"])).toBe(0);
    expect(await read(["agents", "list"])).toBe(0);
    expect(await read(["check"])).toBe(0);
    expect(await read(["scope", "--staged"])).toBe(0);
    expect(await read(["next", "--json"])).toBe(0);
    expect(await read(["task", id, "--json"])).toBe(0);
    expect(existsSync(marker)).toBe(false);
  });

  test("ari done finishes a task whose gates only run contract checks, and ari verify then passes", async () => {
    const id = await everything();
    repo.write(FEATURE, "done\n");

    const done = await ariJson<{ outcome: string }>(repo, ["done"], UNTRUSTED);
    await commit("finish");
    const verified = await ari(repo, ["verify", "--all", "--json"], UNTRUSTED);

    expect(done.outcome).toBe("done");
    expect(verified.exitCode).toBe(0);
    expect(JSON.parse(readFileSync(join(repo.root, `.ari/tasks/${id}.json`), "utf8")).status).toBe("done");
    expect(existsSync(marker)).toBe(false);
  });
});

describe("ari approve --config", () => {
  beforeEach(async () => {
    configure({ agents: { builder: builder() }, routing: { default: "builder" } });
    await commit("config");
  });

  test("shows what ari would run and exits 1 while the commands are not trusted", async () => {
    const result = await ari(repo, ["approve", "--config", "--json"], UNTRUSTED);
    const report = JSON.parse(result.stdout) as Report;

    expect(result.exitCode).toBe(1);
    expect(report).toMatchObject({ action: "none", environment: false, root: repo.root, state: "untrusted" });
    expect(report.commands).toEqual([
      {
        command: expect.stringContaining("builder {prompt}"),
        environment: "the base set of variables only",
        source: "agents.builder.command",
      },
    ]);
    const text = await ari(repo, ["approve", "--config"], UNTRUSTED);
    expect(text.stdout).toContain("not trusted");
    expect(text.stdout).toContain("agents.builder.command:");
    expect(text.stdout).toContain("ari approve --config --yes");
  });

  test("--yes records trust for this exact configuration, and ari run then works without the variable", async () => {
    await readiedTask();

    const granted = await ari(repo, ["approve", "--config", "--yes", "--json"], UNTRUSTED);

    const report = JSON.parse(granted.stdout) as Report;
    expect(granted.exitCode).toBe(0);
    expect(report).toMatchObject({ action: "trusted", state: "trusted", trustedSha256: report.sha256 });
    expect(records()).toHaveLength(1);
    const run = await ariJson<{ outcome: string }>(repo, ["run"], UNTRUSTED);
    expect(run.outcome).toBe("done");
    expect(existsSync(marker)).toBe(true);
    const again = await ariJson<Report>(repo, ["approve", "--config"], UNTRUSTED);
    expect(again).toMatchObject({ action: "none", state: "trusted" });
  });

  test("stops trusting a configuration whose commands changed, but not one whose routing did", async () => {
    await expectOk(repo, ["approve", "--config", "--yes"]);
    configure({ routing: { default: "builder", stages: { implement: "builder" } } });
    expect((await ariJson<Report>(repo, ["approve", "--config"], UNTRUSTED)).state).toBe("trusted");

    configure({ regression: { setup: ["bun install"] } });
    const changed = await ari(repo, ["approve", "--config", "--json"], UNTRUSTED);

    expect(changed.exitCode).toBe(1);
    expect(JSON.parse(changed.stdout)).toMatchObject({ state: "changed" });
    await readiedTask();
    expect((await failure(["run"])).message).toContain("the commands in .ari changed since you trusted them");
    expect(existsSync(marker)).toBe(false);
  });

  test("--revoke forgets the record, and says so when there is none", async () => {
    await expectOk(repo, ["approve", "--config", "--yes"]);

    const revoked = await ariJson<Revoked>(repo, ["approve", "--config", "--revoke"], UNTRUSTED);
    const nothing = await ariJson<Revoked>(repo, ["approve", "--config", "--revoke"], UNTRUSTED);

    expect(revoked).toEqual({
      action: "revoked",
      environment: false,
      repository: join(repo.root, ".git"),
      root: repo.root,
    });
    expect(nothing.action).toBe("none");
    expect(records()).toEqual([]);
    await readiedTask();
    expectRefusal(await failure(["run"]), "Cannot run an agent");
  });

  test("--revoke and --yes together are a usage error", async () => {
    const result = await ari(repo, ["approve", "--config", "--revoke", "--yes"], UNTRUSTED);

    expect(result.exitCode).toBe(2);
    expect(records()).toEqual([]);
  });

  test("ARI_TRUST_CONFIG=1 runs the commands without a record and writes none", async () => {
    await readiedTask();

    const run = await ariJson<{ outcome: string }>(repo, ["run"], { env: { ARI_TRUST_CONFIG: "1" } });
    const status = await ari(repo, ["approve", "--config", "--json"], { env: { ARI_TRUST_CONFIG: "1" } });

    expect(run.outcome).toBe("done");
    expect(status.exitCode).toBe(0);
    expect(JSON.parse(status.stdout)).toMatchObject({ environment: true, state: "untrusted" });
    expect(records()).toEqual([]);
  });

  test.each(["true", "yes", "0", ""])("ARI_TRUST_CONFIG=%j does not count as the opt-in", async (value) => {
    await readiedTask();

    expectRefusal(await failure(["run"], { env: { ARI_TRUST_CONFIG: value } }), "Cannot run an agent");
    expect(existsSync(marker)).toBe(false);
  });

  test("a configuration that starts no command needs no trust", async () => {
    configure({ agents: {}, routing: { default: null, stages: {}, review: null } });
    const result = await ari(repo, ["approve", "--config", "--json"], UNTRUSTED);

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({ commands: [], state: "not-required" });
  });
});

describe("in a terminal", () => {
  beforeEach(async () => {
    configure({ agents: { builder: builder() }, routing: { default: "builder" } });
    await commit("config");
    await readiedTask();
  });

  test("ari run lists the commands, asks with a default of no, and records an approval", async () => {
    const session = await inTerminal(repo, ["run"], { [PROMPT(repo.root)]: true }, UNTRUSTED.env);

    expect(session.exitCode).toBe(0);
    expect(session.shown).toEqual([{ initial: false, kind: "confirm", message: PROMPT(repo.root) }]);
    expect(session.stdout).toContain("agents.builder.command:");
    expect(existsSync(marker)).toBe(true);
    expect(records()).toHaveLength(1);
  });

  test.each<["no" | "cancel", boolean | "<cancel>"]>([
    ["no", false],
    ["cancel", "<cancel>"],
  ])("ari run does not start the agent when the answer is %s, and still fails", async (_label, answer) => {
    const session = await inTerminal(repo, ["run"], { [PROMPT(repo.root)]: answer }, UNTRUSTED.env);

    expect(session.exitCode).toBe(1);
    expect(existsSync(marker)).toBe(false);
    expect(records()).toEqual([]);
  });

  test("ari approve --config asks, and a yes records the trust", async () => {
    const session = await inTerminal(repo, ["approve", "--config"], { [PROMPT(repo.root)]: true }, UNTRUSTED.env);

    expect(session.exitCode).toBe(0);
    expect(session.stdout).toContain("trusted since");
    expect(records()).toHaveLength(1);
  });

  test("never asks in JSON mode, where there is no terminal to ask", async () => {
    const session = await inTerminal(repo, ["run", "--json"], {}, UNTRUSTED.env);

    expect(session.exitCode).toBe(1);
    expect(session.shown).toEqual([]);
    expect(existsSync(marker)).toBe(false);
  });
});

describe("the characters of the commands that a person reads", () => {
  const SCRIPT = "set -e\nif true; then\n\techo ok\nfi";
  const OTHERS = "x\u007f\u009b\u2066\u200b\u2028\u{e0041}y";
  const OTHERS_SHOWN = "x\\u007f\\u009b\\u2066\\u200b\\u2028\\udb40\\udc41y";
  const PACK = [
    "name: gated",
    "description: Command gates",
    "stages:",
    "  - name: implement",
    "    instruction: Implement it.",
    "    gates:",
    "      - kind: command",
    "        run: |",
    "          bun run lint",
    "          bun run test",
    '      - { kind: command, run: "echo \\u001b[8m\\u202e" }',
    "",
  ].join("\n");

  test("ari approve --config escapes them, indents the further lines of a command and leaves --json as it is", async () => {
    repo.write(".ari/packs/gated.yaml", PACK);
    configure({
      agents: { builder: { command: ["builder", OTHERS, "{prompt}"] } },
      regression: { setup: [SCRIPT, OTHERS] },
      review: { argus: { config: "../\u202ereviews.json" }, command: HIDING },
    });

    const text = await ari(repo, ["approve", "--config"], UNTRUSTED);
    const report = await ariJson<Report>(repo, ["approve", "--config"], UNTRUSTED);

    expect(text.stdout).not.toMatch(HIDDEN_CHARACTER);
    expect(text.stdout).toContain(`agents.builder.command: builder "${OTHERS_SHOWN}" {prompt}\n`);
    expect(text.stdout).toContain(`review.command: ${HIDING_SHOWN}\n`);
    expect(text.stdout).toContain('--config "../\\u202ereviews.json"');
    expect(text.stdout).toContain("regression.setup[0]: set -e\n    if true; then\n    \techo ok\n    fi\n");
    expect(text.stdout).toContain(`regression.setup[1]: ${OTHERS_SHOWN}\n`);
    expect(text.stdout).toContain("command gate: bun run lint\n    bun run test\n");
    expect(text.stdout).toContain("command gate: echo \\u001b[8m\\u202e\n");
    expect(report.commands.map((entry) => entry.command)).toEqual(
      expect.arrayContaining([HIDING, SCRIPT, OTHERS, "echo \u001b[8m\u202e"]),
    );
  });

  test("ari approve --config shows the model that reaches each agent command", async () => {
    configure({
      agents: {
        appended: { command: ["tool", "{prompt}"], model: "a.b", modelFlag: "--settings" },
        optional: { command: ["tool", "{prompt}"], modelFlag: "--model" },
        placed: { command: ["tool", "--m={model}", "{prompt}"], model: "large", modelFlag: "--unused" },
        plain: { command: ["tool", "{prompt}"] },
        routed: { command: ["tool", "{model}", "{prompt}"] },
      },
    });

    const { stdout } = await ari(repo, ["approve", "--config"], UNTRUSTED);

    const shown = (name: string, command: string, model: string[]): string =>
      [`agents.${name}.command: ${command}`, ...model, "  environment:"].join("\n");
    expect(stdout).toContain(shown("appended", "tool {prompt}", ["  model: appends --settings a.b by default"]));
    expect(stdout).toContain(
      shown("optional", "tool {prompt}", ["  model: appends --model {model} when a model is named"]),
    );
    expect(stdout).toContain(
      shown("placed", "tool --m={model} {prompt}", ["  model: fills {model} with large by default"]),
    );
    expect(stdout).toContain(shown("plain", "tool {prompt}", []));
    expect(stdout).toContain(
      shown("routed", "tool {model} {prompt}", ["  model: fills {model} when a model is named"]),
    );
    expect(stdout).not.toMatch(HIDDEN_CHARACTER);
  });

  test("ari approve --config refuses a model with a hidden character, naming the key and the rule", async () => {
    configure({
      agents: { appended: { command: ["tool", "{prompt}"], model: "a\u{202e}b", modelFlag: "--settings" } },
    });

    const text = await ari(repo, ["approve", "--config"], UNTRUSTED);
    const error = await failure(["approve", "--config"]);

    const message = `Invalid config: agents.appended.model must be a model name: ${MODEL_RULE}`;
    expect(text.exitCode).toBe(1);
    expect(text.stderr).toContain(message);
    expect(error.message).toBe(message);
    for (const output of [text.stdout, text.stderr]) expect(output).not.toMatch(HIDDEN_CHARACTER);
    expect(records()).toEqual([]);
  });

  test.each([["approve --config"], ["run"]])("the prompt of ari %s escapes them too", async (command) => {
    configure({ agents: { builder: builder() }, review: { command: HIDING }, routing: { default: "builder" } });
    await commit("config");
    await readiedTask();

    const session = await inTerminal(repo, command.split(" "), { [PROMPT(repo.root)]: false }, UNTRUSTED.env);

    expect(session.shown).toHaveLength(1);
    expect(session.stdout).toContain(`review.command: ${HIDING_SHOWN}`);
    for (const raw of ["\r", "\u001b[2K", "\u202e"]) expect(session.stdout).not.toContain(raw);
    expect(records()).toEqual([]);
  });
});
