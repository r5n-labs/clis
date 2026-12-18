import { beforeEach, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { ari, ariWithoutTerminal } from "../helpers/cli";
import { createRepo, perTestRepo } from "../helpers/git-repo";
import { installationPath, installer, prepareInstallation } from "../helpers/installation";
import { ENTER, inPty } from "../helpers/pty";
import {
  allowSigners,
  makeKey,
  requireSigning,
  SIGNER,
  SIGNERS_PATH,
  signerLine,
  signingKey,
  type TestKey,
} from "../helpers/signing";
import { type Answer, INITIAL, inTerminal, runWithTerminal, type TerminalSession } from "../helpers/terminal";

type Row = {
  kind: string;
  agent: string | null;
  scope: string;
  file: string | null;
  key: string | null;
  action: string;
  detail: string | null;
  reason: string | null;
  hint: string | null;
  undo: string | null;
};
type Check = { name: string; ok: boolean; detail: string; hint: string | null };
type Report = { ok: boolean; dryRun: boolean; check: boolean; upToDate: boolean; targets: Row[]; checks: Check[] };
type Failure = { error: { _tag: string; message: string; hint: string; exitCode: number } };
type DoctorCheck = { name: string; status: string; detail: string };

const CONFIG = ".ari/config.json";
const SIGNING = "--signing";
const WRITE = "Write these changes?";
const QUESTION = "Require a signature on people's decisions?";
const NEEDS_TERMINAL = "InstallSigningNeedsTerminal";
const IN_RUN = { ARI_RUN: "run-20261218" };
const BOM = String.fromCodePoint(0xfeff);
const NBSP = String.fromCodePoint(0xa0);
const NO_TOUCH =
  "your signing key (ssh-ed25519) needs no touch, so any process running as you, an agent included, can sign with it";
const GUIDED: Record<string, Answer> = {
  "Default methodology pack for new tasks": INITIAL,
  "Run tasks and reviews on different agents or models?": false,
  "What should ari install?": INITIAL,
  "Which agents do you use in this repository?": INITIAL,
  [WRITE]: true,
};
const GUIDED_ORDER = [
  "Default methodology pack for new tasks",
  "Which agents do you use in this repository?",
  "What should ari install?",
  "Run tasks and reviews on different agents or models?",
];

const repo = perTestRepo(() => createRepo({ initialise: false }));
const { install, installJson } = installer<Report>(() => repo);

beforeEach(async () => {
  await prepareInstallation(repo);
});

async function setUp(): Promise<void> {
  const result = await install([]);
  if (result.exitCode !== 0) throw new Error(`ari install failed: ${result.stderr}`);
  await repo.commitAll("set up ari");
}

async function personKey(): Promise<TestKey> {
  const key = await makeKey(repo, "person");
  await signingKey(repo, key);
  return key;
}

function signersLine(key: TestKey): string {
  return `${SIGNER} namespaces="ari-decision" ${key.publicKey}\n`;
}

function guided(
  script: Record<string, Answer>,
  flags: readonly string[] = [],
  env: Record<string, string> = {},
): Promise<TerminalSession> {
  return inTerminal(repo, ["install", ...flags], script, { ...env, PATH: installationPath(repo) });
}

function messages(session: TerminalSession): string[] {
  return session.shown.map((prompt) => prompt.message);
}

async function clean(): Promise<string> {
  return repo.git("status", "--porcelain", "--untracked-files=all");
}

function signingRows(report: Report): Row[] {
  return report.targets.filter((row) => row.kind === "signing");
}

function plannedRows(key: TestKey, signers = "created"): Row[] {
  const base = { agent: null, hint: null, kind: "signing", reason: null, scope: "project", undo: null };
  return [
    {
      ...base,
      action: signers,
      detail: `ssh-ed25519 ${key.fingerprint} (user.signingkey from the local git config)`,
      file: SIGNERS_PATH,
      key: SIGNER,
    },
    { ...base, action: "updated", detail: "required", file: CONFIG, key: "decisions.signing" },
  ];
}

async function signingCheckOfDoctor(): Promise<DoctorCheck | undefined> {
  const result = await ari(repo, ["doctor", "--json"]);
  return (JSON.parse(result.stdout) as { checks: DoctorCheck[] }).checks.find(
    (check) => check.name === "decision signing",
  );
}

describe("ari install --signing in a terminal", () => {
  test("writes the signer line and the configuration only after the confirmation, and doctor then warns only about touch", async () => {
    await setUp();
    const key = await personKey();

    const run = await inPty(repo, ["install", SIGNING], [{ keys: [ENTER], prompt: WRITE }]);

    expect(run.exitCode).toBe(0);
    expect(run.transcript).toContain("Decision signing");
    expect(run.transcript).toContain(SIGNER);
    expect(run.transcript).toContain(key.fingerprint);
    expect(run.transcript).toContain("ari 0.10 rejects decisions in .ari/config.json: upgrade every copy");
    expect(repo.read(SIGNERS_PATH)).toBe(signersLine(key));
    expect(JSON.parse(repo.read(CONFIG)).decisions).toEqual({ signing: "required" });
    expect(await signingCheckOfDoctor()).toMatchObject({ detail: NO_TOUCH, status: "warn" });
  });

  test("given alone asks nothing but the confirmation, and declining it writes nothing", async () => {
    await setUp();
    await personKey();

    const session = await guided({ [WRITE]: false }, [SIGNING]);

    expect(session.exitCode).toBe(0);
    expect(messages(session)).toEqual([WRITE]);
    expect(session.stdout).toContain("Cancelled, nothing changed");
    expect(await clean()).toBe("");
  });

  test("a second run reports the target unchanged, asks nothing and writes no byte, and --check then passes", async () => {
    await setUp();
    const key = await personKey();
    expect((await guided({ [WRITE]: true }, [SIGNING])).exitCode).toBe(0);
    await repo.commitAll("signing");

    const again = await guided({}, [SIGNING]);
    const checked = await installJson([SIGNING, "--check"]);

    expect(again.exitCode).toBe(0);
    expect(again.shown).toEqual([]);
    expect(again.stdout).toContain("Everything is up to date");
    expect(await clean()).toBe("");
    expect(repo.read(SIGNERS_PATH)).toBe(signersLine(key));
    expect(checked.result.exitCode).toBe(0);
    expect(signingRows(checked.report).map((row) => [row.file, row.action])).toEqual([
      [SIGNERS_PATH, "unchanged"],
      [CONFIG, "unchanged"],
    ]);
    expect(checked.report.checks.length).toBeGreaterThan(0);
    expect(checked.report.checks.every((check) => check.ok && check.name === "decision signing")).toBe(true);
  });

  test("keeps the rest of .ari/config.json byte for byte", async () => {
    await setUp();
    await personKey();
    const layout = '{\n    "testGlobs": ["**/*.spec.ts"],\n    "pack": "tdd"\n}\n';
    repo.write(CONFIG, layout);
    await repo.commitAll("layout");

    expect((await guided({ [WRITE]: true }, [SIGNING])).exitCode).toBe(0);

    expect(repo.read(CONFIG)).toBe(
      '{\n    "testGlobs": ["**/*.spec.ts"],\n    "pack": "tdd",\n    "decisions": {\n        "signing": "required"\n    }\n}\n',
    );
  });
});

describe("ari install --signing outside a terminal", () => {
  test("refuses piped streams and --json before writing anything, and --yes with a usage error", async () => {
    await setUp();
    await personKey();

    const piped = await ariWithoutTerminal(repo, ["install", SIGNING]);
    const pipedJson = await ariWithoutTerminal(repo, ["install", SIGNING, "--json"]);
    const json = await runWithTerminal(repo, ["install", SIGNING, "--json"], { stdin: true, stdout: true });
    const halfway = await runWithTerminal(repo, ["install", SIGNING], { stdin: true, stdout: false });
    const yes = await ariWithoutTerminal(repo, ["install", SIGNING, "--yes"]);
    const yesDry = await ariWithoutTerminal(repo, ["install", SIGNING, "--yes", "--dry-run"]);

    expect(piped.exitCode).toBe(1);
    expect(piped.stderr).toContain("so it writes only after a person confirms the plan in a terminal");
    for (const result of [pipedJson, json]) {
      expect(result.exitCode).toBe(1);
      expect((JSON.parse(result.stdout) as Failure).error._tag).toBe(NEEDS_TERMINAL);
    }
    expect(halfway.exitCode).toBe(1);
    expect(halfway.stderr).toContain("stdin and stdout must both be terminals");
    for (const result of [yes, yesDry]) {
      expect(result.exitCode).toBe(2);
      expect(result.stderr).toContain("--signing needs your confirmation; drop --yes");
    }
    expect(await clean()).toBe("");
  });

  test("--dry-run and --check show the plan without writing, and alone it plans only its target", async () => {
    await setUp();
    const key = await personKey();

    const planned = await installJson([SIGNING, "--dry-run"]);
    const checked = await installJson([SIGNING, "--check"]);
    const text = await install([SIGNING, "--dry-run"]);

    expect(planned.result.exitCode).toBe(0);
    expect(planned.report).toMatchObject({ dryRun: true, ok: true });
    expect(planned.report.targets).toEqual(plannedRows(key));
    expect(checked.result.exitCode).toBe(1);
    expect(checked.report.checks.find((check) => check.name === "install plan")).toMatchObject({
      detail: "2 file(s) would change: decision signing",
      hint: "ari install --signing",
      ok: false,
    });
    expect(text.stdout).toContain(key.fingerprint);
    expect(await clean()).toBe("");
  });

  test("plans the configuration and the AGENTS.md block too in a repository that is not set up", async () => {
    await personKey();

    const planned = await installJson([SIGNING, "--dry-run"]);

    expect(planned.result.exitCode).toBe(0);
    expect(planned.report.targets.map((row) => [row.kind, row.file, row.action])).toEqual([
      ["config", CONFIG, "created"],
      ["config", "AGENTS.md", "created"],
      ["signing", SIGNERS_PATH, "created"],
      ["signing", CONFIG, "updated"],
    ]);
    expect(existsSync(join(repo.root, ".ari"))).toBe(false);
  });

  test("leaves a line that lists the key for the principal unchanged, and adds one for a key listed only elsewhere", async () => {
    await setUp();
    const key = await personKey();
    allowSigners(repo, ["# people who decide", signerLine(key, "*@example.test", 'namespaces="ari-decision"')]);
    const listed = await installJson([SIGNING, "--dry-run"]);
    allowSigners(repo, [signerLine(key, SIGNER, 'namespaces="git"')]);
    const elsewhere = await installJson([SIGNING, "--dry-run"]);

    expect(signingRows(listed.report).map((row) => row.action)).toEqual(["unchanged", "updated"]);
    expect(elsewhere.report.targets).toEqual(plannedRows(key, "updated"));
  });

  test.each([
    ["an unquoted namespaces value", "namespaces=ari-decision"],
    ["an unknown option", 'no-such-option,namespaces="ari-decision"'],
    ["cert-authority", 'cert-authority,namespaces="ari-decision"'],
    ["a valid-after in the first century", 'namespaces="ari-decision",valid-after="00710101"'],
    ["a valid-before in the first century", 'namespaces="ari-decision",valid-before="00991231"'],
  ])("adds a line when the only line of the key has %s, which ssh-keygen does not count", async (_case, options) => {
    await setUp();
    const key = await personKey();
    allowSigners(repo, [signerLine(key, SIGNER, options)]);

    const planned = await installJson([SIGNING, "--dry-run"]);

    expect(planned.result.exitCode).toBe(0);
    expect(planned.report.targets).toEqual(plannedRows(key, "updated"));
  });

  test.each([
    ["a byte order mark before the principal", (key: TestKey) => `${BOM}${signersLine(key)}`],
    [
      "a no-break space before the key",
      (key: TestKey) => `${SIGNER} namespaces="ari-decision"${NBSP}${key.publicKey}\n`,
    ],
  ])(
    "adds a line when the only line of the key has %s, as ssh-keygen splits fields only at spaces and tabs",
    async (_case, line) => {
      await setUp();
      const key = await personKey();
      repo.write(SIGNERS_PATH, line(key));

      const planned = await installJson([SIGNING, "--dry-run"]);

      expect(planned.result.exitCode).toBe(0);
      expect(planned.report.targets).toEqual(plannedRows(key, "updated"));
    },
  );

  test("leaves a line unchanged whose namespaces value holds an escaped quote, as ssh-keygen reads it", async () => {
    await setUp();
    const key = await personKey();
    allowSigners(repo, [signerLine(key, SIGNER, 'namespaces="ari-decision,a\\"b"')]);

    const planned = await installJson([SIGNING, "--dry-run"]);

    expect(signingRows(planned.report).map((row) => row.action)).toEqual(["unchanged", "updated"]);
  });

  test.each([
    ['valid-before="20200101"', "only until 2020-01-01 00:00:00 UTC"],
    ['valid-before="20200101Z"', "only until 2020-01-01 00:00:00 UTC"],
    ['valid-after="20990101"', "only from 2099-01-01 00:00:00 UTC"],
  ])("refuses to list again a key whose line with %s does not cover now", async (options, window) => {
    await setUp();
    const key = await personKey();
    allowSigners(repo, [signerLine(key, SIGNER, options)]);
    await repo.commitAll("a limited key");

    const planned = await installJson([SIGNING, "--dry-run"]);

    expect(planned.result.exitCode).toBe(1);
    const [row] = planned.report.targets;
    expect(row).toMatchObject({
      action: "failed",
      kind: "signing",
      reason: `line 1 of .ari/allowed_signers lists your key ssh-ed25519 ${key.fingerprint} ${window}, so ari will not list it again`,
    });
    expect(row?.hint).toContain("valid-before");
    expect(await clean()).toBe("");
  });

  test("together with other layers it plans them first, and --check keeps every flag but --yes", async () => {
    await setUp();
    await personKey();

    const planned = await installJson(["--git-hooks", SIGNING, "--dry-run"]);
    const checked = await installJson(["--agent", "claude", "--hooks", SIGNING, "--check"]);

    expect(planned.result.exitCode).toBe(0);
    expect(planned.report.targets.map((row) => row.kind)).toEqual(["git", "git", "signing", "signing"]);
    expect(checked.result.exitCode).toBe(1);
    expect(checked.report.targets.map((row) => row.kind)).toEqual(["hooks", "memory", "signing", "signing"]);
    expect(checked.report.checks.find((check) => check.name === "install plan")?.hint).toBe(
      "ari install --agent claude --hooks --signing",
    );
    expect(await clean()).toBe("");
  });

  test("refuses inside an unattended run, in a terminal and with --dry-run, before it reads anything", async () => {
    await setUp();
    await personKey();

    const terminal = await guided({ [WRITE]: true }, [SIGNING], IN_RUN);
    const dry = await install([SIGNING, "--dry-run", "--json"], { env: IN_RUN });

    expect(terminal.exitCode).toBe(1);
    expect(terminal.shown).toEqual([]);
    expect(terminal.stderr).toContain("'ari install --signing' refuses to run inside an unattended 'ari run'");
    expect(dry.exitCode).toBe(1);
    expect((JSON.parse(dry.stdout) as Failure).error._tag).toBe("InsideRun");
    expect(await clean()).toBe("");
  });

  test("refuses inside an unattended run before it reads the flags or looks for a repository", async () => {
    const outside = await ari(repo, ["install", SIGNING, "--dry-run", "--json"], { cwd: repo.parent, env: IN_RUN });
    const badModel = await install([SIGNING, "--dry-run", "--task-model", "gpt 5 mini", "--json"], { env: IN_RUN });

    for (const result of [outside, badModel]) {
      expect(result.exitCode).toBe(1);
      expect((JSON.parse(result.stdout) as Failure).error._tag).toBe("InsideRun");
    }
  });

  test("refuses, naming the git settings, when git cannot sign with SSH or user.email is a pattern", async () => {
    await setUp();
    const unset = await installJson([SIGNING, "--dry-run"]);
    await personKey();
    await repo.git("config", "user.email", "*@example.test");
    const pattern = await installJson([SIGNING, "--dry-run"]);

    expect(unset.result.exitCode).toBe(1);
    const [row] = unset.report.targets;
    expect(row).toMatchObject({
      action: "failed",
      kind: "signing",
      reason: "git cannot sign with SSH here: gpg.format is not ssh",
    });
    for (const setting of ["gpg.format ssh", "user.signingkey", "user.email"]) expect(row?.hint).toContain(setting);
    expect(pattern.result.exitCode).toBe(1);
    expect(pattern.report.targets[0]?.reason).toBe(
      'user.email "*@example.test" cannot name you in .ari/allowed_signers',
    );
    expect(await clean()).toBe("");
  });
});

describe("the guided ari install and signing", () => {
  test("asks after the routing question, with no as the default, when git can sign, and writes signing on yes", async () => {
    const key = await personKey();

    const session = await guided({ ...GUIDED, [QUESTION]: true });

    expect(session.exitCode).toBe(0);
    expect(messages(session)).toEqual([...GUIDED_ORDER, QUESTION, WRITE]);
    expect(session.shown.find((prompt) => prompt.message === QUESTION)?.initial).toBe(false);
    expect(session.stdout).toContain(key.fingerprint);
    expect(repo.read(SIGNERS_PATH)).toBe(signersLine(key));
    expect(JSON.parse(repo.read(CONFIG)).decisions).toEqual({ signing: "required" });
  });

  test("declining writes no signing", async () => {
    await personKey();

    const declined = await guided({ ...GUIDED, [QUESTION]: false });

    expect(declined.exitCode).toBe(0);
    expect(messages(declined)).toEqual([...GUIDED_ORDER, QUESTION, WRITE]);
    expect(JSON.parse(repo.read(CONFIG)).decisions).toBeUndefined();
    expect(existsSync(join(repo.root, SIGNERS_PATH))).toBe(false);
  });

  test("git without an SSH signing key is never asked, and the sequence stays as it was", async () => {
    await repo.git("config", "user.signingkey", join(repo.parent, "person"));

    const session = await guided(GUIDED);

    expect(session.exitCode).toBe(0);
    expect(messages(session)).toEqual([...GUIDED_ORDER, WRITE]);
    expect(existsSync(join(repo.root, SIGNERS_PATH))).toBe(false);
  });

  test("is not asked when signing is already required", async () => {
    await setUp();
    await personKey();
    requireSigning(repo);
    allowSigners(repo, ["# people who decide"]);

    const session = await guided(GUIDED);

    expect(session.exitCode).toBe(0);
    expect(messages(session)).toEqual([...GUIDED_ORDER.slice(1), WRITE]);
  });

  test("--no-signing answers the question with no", async () => {
    await personKey();

    const session = await guided(GUIDED, ["--no-signing"]);

    expect(session.exitCode).toBe(0);
    expect(messages(session)).toEqual([...GUIDED_ORDER, WRITE]);
    expect(existsSync(join(repo.root, SIGNERS_PATH))).toBe(false);
  });

  test("is not asked inside an unattended run", async () => {
    await personKey();

    const session = await guided(GUIDED, [], IN_RUN);

    expect(session.exitCode).toBe(0);
    expect(messages(session)).toEqual([...GUIDED_ORDER, WRITE]);
    expect(existsSync(join(repo.root, SIGNERS_PATH))).toBe(false);
  });

  test.each([
    ["a user.email that is a pattern", "*@example.test", null],
    ["a key whose line has passed its valid-before", SIGNER, 'valid-before="20200101"'],
  ])("is not asked for %s, which install would refuse, so the rest still applies", async (_case, email, options) => {
    const key = await personKey();
    await repo.git("config", "user.email", email);
    if (options !== null) allowSigners(repo, [signerLine(key, SIGNER, options)]);

    const session = await guided({ ...GUIDED, [QUESTION]: true });

    expect(session.exitCode).toBe(0);
    expect(messages(session)).toEqual([...GUIDED_ORDER, WRITE]);
    expect(JSON.parse(repo.read(CONFIG)).decisions).toBeUndefined();
    expect(existsSync(join(repo.root, "AGENTS.md"))).toBe(true);
  });

  test("--yes never turns signing on, even when git can sign", async () => {
    await personKey();

    const yes = await install(["--agent", "claude,codex", "--yes"]);

    expect(yes.exitCode).toBe(0);
    expect(JSON.parse(repo.read(CONFIG)).decisions).toBeUndefined();
    expect(existsSync(join(repo.root, SIGNERS_PATH))).toBe(false);
  });
});
