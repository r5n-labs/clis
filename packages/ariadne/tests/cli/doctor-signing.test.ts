import { describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { sha256Hex } from "../../src/domain/hash";
import { type AriResult, ari } from "../helpers/cli";
import { perTestRepo, seededRepo, type TestRepo } from "../helpers/git-repo";
import {
  allowSigners,
  makeKey,
  requireSigning,
  SIGNER,
  SIGNERS_PATH,
  signerLine,
  signingKey,
  signWith,
  type TestKey,
  verifiesWith,
} from "../helpers/signing";

type Check = { name: string; status: "ok" | "warn" | "fail"; detail: string; hint: string | null };
type Report = { ok: boolean; checks: Check[]; skipped: { name: string; reason: string }[] };

const NAME = "decision signing";
const INSTALL_SIGNING = "ari install --signing";
const OFF =
  "decisions.signing is off: an agent that edits .ari/tasks can forge approvals, answers and accepted contracts";
const CANNOT = "you cannot record decisions here: ";
const NO_TOUCH =
  "your signing key (ssh-ed25519) needs no touch, so any process running as you, an agent included, can sign with it";
const SK_TYPE = "sk-ssh-ed25519@openssh.com";
const SK_BLOB = Buffer.from("a security key blob that only the doctor test reads").toString("base64");
const NO_TOUCH_REQUIRED = "; the key asks for a touch unless it was made with no-touch-required";
const EXECUTABLE = 0o755;
const PADDING = /=+$/;
const PROBE = '{"probe":true}';
const NAMESPACES = 'namespaces="ari-decision"';
const BOM = String.fromCodePoint(0xfeff);
const NBSP = String.fromCodePoint(0xa0);
const WIDE_SPACE = String.fromCodePoint(0x3000);

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

async function doctor(
  repository: TestRepo,
  env: Record<string, string> = {},
): Promise<{ result: AriResult; report: Report }> {
  const result = await ari(repository, ["doctor", "--json"], { env });
  if (result.stdout.length === 0) throw new Error(`ari doctor printed nothing: ${result.stderr}`);
  return { report: JSON.parse(result.stdout) as Report, result };
}

async function signingCheck(env: Record<string, string> = {}): Promise<Check> {
  const { report } = await doctor(repo, env);
  const check = report.checks.find((candidate) => candidate.name === NAME);
  if (check === undefined) throw new Error(`No check named ${NAME} in ${report.checks.map((item) => item.name)}`);
  return check;
}

async function listedKey(options = NAMESPACES): Promise<TestKey> {
  const key = await makeKey(repo, "person");
  await signingKey(repo, key);
  allowSigners(repo, [signerLine(key, SIGNER, options)]);
  requireSigning(repo);
  return key;
}

async function opensshAccepts(key: TestKey): Promise<boolean> {
  const signature = await signWith(repo, key, PROBE);
  const entry = { at: new Date().toISOString(), kind: "stage" as const, payload: PROBE, signature, signer: SIGNER };
  return verifiesWith(repo, repo.read(SIGNERS_PATH), entry);
}

function unlistedKey(key: TestKey): string {
  return `${CANNOT}.ari/allowed_signers does not list your key ssh-ed25519 ${key.fingerprint} for ${SIGNER} in the namespace ari-decision`;
}

function fingerprintOf(blob: string): string {
  const digest = new Bun.CryptoHasher("sha256").update(Buffer.from(blob, "base64")).digest("base64");
  return `SHA256:${digest.replace(PADDING, "")}`;
}

function program(name: string, marker: string): string {
  const directory = join(repo.parent, `${name}-bin`);
  mkdirSync(directory, { recursive: true });
  const path = join(directory, name);
  writeFileSync(path, `#!/bin/sh\ntouch "${marker}"\n`);
  chmodSync(path, EXECUTABLE);
  return path;
}

function snapshot(directory: string): Record<string, string> {
  const entries: Record<string, string> = {};
  const skipped = join(directory, "home", "Library");
  const walk = (path: string): void => {
    for (const name of readdirSync(path)) {
      const full = join(path, name);
      if (full === skipped) continue;
      const stats = statSync(full);
      if (stats.isDirectory()) walk(full);
      else entries[full] = `${sha256Hex(readFileSync(full))} ${stats.mtimeMs}`;
    }
  };
  walk(directory);
  return entries;
}

describe("the decision signing check of ari doctor", () => {
  test("comes right after trust and warns while signing is absent or off, naming ari install --signing", async () => {
    const { report, result } = await doctor(repo);
    const names = report.checks.map((check) => check.name);

    expect(result.exitCode).toBe(0);
    expect(names.indexOf(NAME)).toBe(names.indexOf("trust") + 1);
    expect(report.checks[names.indexOf(NAME)]).toEqual({
      detail: OFF,
      hint: INSTALL_SIGNING,
      name: NAME,
      status: "warn",
    });

    requireSigning(repo, "off");
    expect(await signingCheck()).toEqual({ detail: OFF, hint: INSTALL_SIGNING, name: NAME, status: "warn" });
  });

  test("is skipped right after trust outside a repository and when the configuration cannot be read", async () => {
    const outside = join(repo.parent, "outside");
    mkdirSync(outside);
    const away = JSON.parse((await ari(repo, ["doctor", "--json"], { cwd: outside })).stdout) as Report;
    repo.write(".ari/config.json", "{");
    const { report } = await doctor(repo);

    for (const skipped of [away.skipped, report.skipped]) {
      const names = skipped.map((skip) => skip.name);
      expect(names.indexOf(NAME)).toBe(names.indexOf("trust") + 1);
    }
    expect(report.checks.some((check) => check.name === NAME)).toBe(false);
  });

  test("fails when signing is required and .ari/allowed_signers is missing or holds a line it cannot read", async () => {
    requireSigning(repo);
    const missing = await doctor(repo);
    allowSigners(repo, ["# people who decide", `${SIGNER} ssh-ed25519 not-a-key`]);
    const unreadable = await signingCheck();

    expect(missing.result.exitCode).toBe(1);
    expect(missing.report.checks.find((check) => check.name === NAME)).toEqual({
      detail: ".ari/allowed_signers is missing, but decisions.signing is required",
      hint: INSTALL_SIGNING,
      name: NAME,
      status: "fail",
    });
    expect(unreadable).toMatchObject({ detail: "line 2 of .ari/allowed_signers cannot be read", status: "fail" });
    expect(unreadable.hint).toContain(".ari/allowed_signers");
  });

  test("fails when ssh-keygen is on no absolute PATH entry, even when a relative entry holds it", async () => {
    await listedKey();
    const tools = join(repo.parent, "git-only");
    const relative = join(repo.parent, "relative-bin");
    mkdirSync(tools);
    mkdirSync(relative);
    symlinkSync(Bun.which("git") ?? "/usr/bin/git", join(tools, "git"));
    symlinkSync(Bun.which("ssh-keygen") ?? "/usr/bin/ssh-keygen", join(relative, "ssh-keygen"));

    const check = await signingCheck({ PATH: `${tools}:../relative-bin` });

    expect(check).toMatchObject({
      detail: "ssh-keygen is not on an absolute PATH entry, so ari cannot check signed decisions",
      status: "fail",
    });
    expect(check.hint).toContain("OpenSSH 8.8 or later");
  });

  test("warns, without failing, when git cannot sign here, naming the reason and the git settings", async () => {
    requireSigning(repo);
    allowSigners(repo, ["# nobody yet"]);
    const unset = await doctor(repo);
    const key = await makeKey(repo, "person");
    await signingKey(repo, key);
    await repo.git("config", "gpg.ssh.program", "/usr/bin/ssh-keygen");
    const planted = await signingCheck();

    expect(unset.result.exitCode).toBe(0);
    const check = unset.report.checks.find((candidate) => candidate.name === NAME);
    expect(check).toMatchObject({ detail: `${CANNOT}gpg.format is not ssh`, status: "warn" });
    expect(check?.hint).toContain("gpg.format ssh");
    expect(check?.hint).toContain("user.signingkey");
    expect(planted).toMatchObject({
      detail: `${CANNOT}gpg.ssh.program is set in the local git config; set it only in your global or system git config`,
      status: "warn",
    });
  });

  test("warns when .ari/allowed_signers lists no key of user.email in the namespace ari-decision", async () => {
    const key = await listedKey('namespaces="git"');
    const other = await makeKey(repo, "other");
    const unlisted = unlistedKey(key);

    expect(await signingCheck()).toEqual({ detail: unlisted, hint: INSTALL_SIGNING, name: NAME, status: "warn" });
    allowSigners(repo, [signerLine(other)]);
    expect((await signingCheck()).detail).toBe(unlisted);
    allowSigners(repo, [signerLine(key, "someone@example.test")]);
    expect((await signingCheck()).detail).toBe(unlisted);
    allowSigners(repo, [signerLine(key, "*@example.test,!ari@example.test")]);
    expect((await signingCheck()).detail).toBe(unlisted);
  });

  test.each([
    ["an unquoted namespaces value", "namespaces=ari-decision"],
    ["an unknown option", 'no-such-option,namespaces="ari-decision"'],
    ["the namespaces option twice", 'namespaces="ari-decision",namespaces="git"'],
    ["a valid-before that is no date", 'valid-before="2020"'],
    ["a valid-before before its valid-after", 'valid-after="20200102",valid-before="20200101"'],
    ["a valid-after in the first century", 'namespaces="ari-decision",valid-after="00710101"'],
    ["a valid-before in the first century", 'namespaces="ari-decision",valid-before="00991231"'],
  ])("fails on a line with %s, as ssh-keygen cannot use it either", async (_case, options) => {
    const key = await listedKey(options);

    const check = await signingCheck();

    expect(check).toMatchObject({ detail: "line 1 of .ari/allowed_signers cannot be read", status: "fail" });
    expect(await opensshAccepts(key)).toBe(false);
  });

  test.each([
    ["a byte order mark before the principal", (key: TestKey) => `${BOM}${signerLine(key, SIGNER, NAMESPACES)}`, true],
    ["a no-break space after the principal", (key: TestKey) => `${SIGNER}${NBSP}${NAMESPACES} ${key.publicKey}`, true],
    [
      "an ideographic space after the principal",
      (key: TestKey) => `${SIGNER}${WIDE_SPACE}${NAMESPACES} ${key.publicKey}`,
      true,
    ],
    ["a no-break space before the key", (key: TestKey) => `${SIGNER} ${NAMESPACES}${NBSP}${key.publicKey}`, false],
    ["a no-break space between principal and key", (key: TestKey) => `${SIGNER}${NBSP}${key.publicKey}`, false],
  ])(
    "does not count a line with %s, as ssh-keygen splits fields only at spaces and tabs",
    async (_case, line, readable) => {
      const key = await makeKey(repo, "person");
      await signingKey(repo, key);
      allowSigners(repo, [line(key)]);
      requireSigning(repo);

      const check = await signingCheck();

      const expected = readable
        ? { detail: unlistedKey(key), status: "warn" }
        : { detail: "line 1 of .ari/allowed_signers cannot be read", status: "fail" };
      expect(check).toMatchObject(expected);
      expect(await opensshAccepts(key)).toBe(false);
    },
  );

  test("counts a line whose namespaces value holds an escaped quote, as ssh-keygen does", async () => {
    const key = await listedKey('namespaces="ari-decision,a\\"b"');

    const check = await signingCheck();

    expect(check.detail).toBe(NO_TOUCH);
    expect(await opensshAccepts(key)).toBe(true);
  });

  test.each(['valid-before="20990101Z"', 'valid-after="20190101000000UTC"'])(
    "fails on a date with a time zone suffix (%s), which OpenSSH before 9.1 rejects",
    async (options) => {
      await listedKey(options);

      expect(await signingCheck()).toMatchObject({
        detail: "line 1 of .ari/allowed_signers cannot be read",
        status: "fail",
      });
    },
  );

  test("warns that the file does not list a key that only a cert-authority line holds, as ssh-keygen reads it", async () => {
    const key = await listedKey('cert-authority,namespaces="ari-decision"');

    const check = await signingCheck();

    expect(check).toEqual({ detail: unlistedKey(key), hint: INSTALL_SIGNING, name: NAME, status: "warn" });
    expect(await opensshAccepts(key)).toBe(false);
  });

  test.each([
    ['valid-before="20200101"', "only until 2020-01-01 00:00:00 UTC"],
    ['namespaces="ari-decision",VALID-AFTER="209901011200"', "only from 2099-01-01 12:00:00 UTC"],
    [
      'valid-after="20190101",valid-before="20200101"',
      "only from 2019-01-01 00:00:00 UTC until 2020-01-01 00:00:00 UTC",
    ],
  ])("warns, naming the line and its dates, when the line with %s does not cover now", async (options, window) => {
    const key = await listedKey(options);

    const check = await signingCheck();

    expect(check).toMatchObject({
      detail: `${CANNOT}line 1 of .ari/allowed_signers lists your key ssh-ed25519 ${key.fingerprint} for ${SIGNER} ${window}`,
      status: "warn",
    });
    expect(check.hint).toContain("user.signingkey");
    expect(await opensshAccepts(key)).toBe(false);
  });

  test("counts a line whose dates cover now, and its options in any case, as ssh-keygen does", async () => {
    const key = await listedKey('Namespaces="ari-decision",valid-after="20190101",valid-before="20990101"');

    const check = await signingCheck();

    expect(check.detail).toBe(NO_TOUCH);
    expect(await opensshAccepts(key)).toBe(true);
  });

  test("warns that a key without touch lets any process sign, once the key is listed", async () => {
    const key = await listedKey('namespaces="git,ari-decision"');
    const check = await signingCheck();
    allowSigners(repo, [signerLine(await makeKey(repo, "unused")), signerLine(key, "*@example.test")]);

    expect(check).toMatchObject({ detail: NO_TOUCH, status: "warn" });
    expect(check.hint).toContain("ssh-add -c");
    expect(check.hint).toContain("sk-");
    expect((await signingCheck()).detail).toBe(NO_TOUCH);
  });

  test("passes for a listed sk- key, naming the principal, the key, the program and its git config scope, and starts nothing", async () => {
    const marker = join(repo.parent, "started");
    const signer = program("signer", marker);
    const keygen = program("ssh-keygen", marker);
    const publicKey = `${SK_TYPE} ${SK_BLOB}`;
    await repo.git("config", "gpg.format", "ssh");
    await repo.git("config", "user.signingkey", `key::${publicKey}`);
    allowSigners(repo, [`${SIGNER} namespaces="ari-decision" ${publicKey}`]);
    requireSigning(repo);
    const path = `${join(keygen, "..")}:${repo.env.PATH ?? ""}`;

    const byDefault = await signingCheck({ PATH: path });
    await repo.git("config", "--global", "gpg.ssh.program", signer);
    const global = await signingCheck({ PATH: path });

    const fingerprint = fingerprintOf(SK_BLOB);
    expect(byDefault).toEqual({
      detail: `signs as ${SIGNER} with ${SK_TYPE} ${fingerprint} through ${keygen} (the default)${NO_TOUCH_REQUIRED}`,
      hint: null,
      name: NAME,
      status: "ok",
    });
    expect(global).toMatchObject({
      detail: `signs as ${SIGNER} with ${SK_TYPE} ${fingerprint} through ${signer} (global git config)${NO_TOUCH_REQUIRED}`,
      status: "ok",
    });
    expect(existsSync(marker)).toBe(false);
  });

  test("reads without writing anything while signing is required", async () => {
    await listedKey();
    await repo.commitAll("signing");
    await doctor(repo);
    const before = snapshot(repo.parent);

    const { result } = await doctor(repo);

    expect(result.exitCode).toBe(0);
    expect(snapshot(repo.parent)).toEqual(before);
    expect(readFileSync(join(repo.root, SIGNERS_PATH), "utf8")).toContain(SIGNER);
  });

  test("prints hidden characters of the git configuration as escapes", async () => {
    const key = await makeKey(repo, "person");
    await signingKey(repo, key);
    await repo.git("config", "user.email", "ari\u001b[2J@example.test");
    allowSigners(repo, ["# nobody yet"]);
    requireSigning(repo);

    const text = await ari(repo, ["doctor"]);

    expect(text.stdout).toContain("ari\\u001b[2J@example.test");
    expect(text.stdout).not.toContain("\u001b[2J");
  });

  test("prints a line break of the git configuration as an escape, so no line can pose as a check", async () => {
    const key = await makeKey(repo, "person");
    await signingKey(repo, key);
    await repo.git("config", "user.email", `ari@example.test\nok    ${NAME}          signs with a touch key`);
    allowSigners(repo, [signerLine(await makeKey(repo, "other"))]);
    requireSigning(repo);

    const text = await ari(repo, ["doctor"]);

    const lines = text.stdout.split("\n").filter((line) => line.includes(NAME));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(`ari@example.test\\u000aok    ${NAME}`);
  });
});
