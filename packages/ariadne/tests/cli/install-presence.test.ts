import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  acceptOverPipes,
  askedReasons,
  codeOf,
  FIRST_ANSWER,
  okIn,
  propose,
  proposedAnswers,
  recordIn,
  SECOND_ANSWER,
  touchId,
  UNTRUSTED,
  untrustedCommands,
} from "../helpers/approve-batch";
import { accepting, blockedTask, failure, taskRecord } from "../helpers/approve-tasks";
import { type AriResult, ari, ariWithoutTerminal } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { TEST_ACCOUNT_HOME_VARIABLE } from "../helpers/presence";
import { inPty } from "../helpers/pty";
import { featureContract, featureTask } from "../helpers/run";
import { allowSigners, NAMESPACE, requireSigning, SIGNER } from "../helpers/signing";
import { type SkKey, skKey } from "../helpers/sk-signature";
import { SK_LOG_VARIABLE, SK_OTHER_KEY_VARIABLE, skSignerFixture, writeOtherKey } from "../helpers/sk-signer";

type Check = { name: string; status: string; detail: string; hint: string | null };

const SETUP = ["install", "--presence"];
const UNDO = ["uninstall", "--presence"];
const AGENT = { CLAUDECODE: "1" };
const SETUP_REASON = "let agents on this machine start ari's approval dialog";
const USAGE_EXIT = 2;
const FAILURE_EXIT = 1;
const REASON_LIMIT = 200;
const LONG_TITLES = 6;
const MANY_COMMANDS = 12;
const TOO_SMALL = "ApproveDialogTooSmall";
const OTHER_HOME = "InstallPresenceOtherHome";

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function permissionPath(): string {
  return join(repo.parent, "home", ".ari", "agent-approvals.json");
}

function permission(): unknown {
  return existsSync(permissionPath()) ? JSON.parse(readFileSync(permissionPath(), "utf8")) : null;
}

function storePermission(text: string): void {
  mkdirSync(dirname(permissionPath()), { recursive: true });
  writeFileSync(permissionPath(), text);
}

async function setUp(env: Record<string, string> = touchId(repo, "accept")): Promise<AriResult> {
  const result = await ari(repo, SETUP, { env });
  if (result.exitCode !== 0) throw new Error(`the setup exited ${result.exitCode}: ${result.stderr}`);
  return result;
}

async function doctorCheck(): Promise<Check | undefined> {
  const result = await ariWithoutTerminal(repo, ["doctor", "--json"]);
  return (JSON.parse(result.stdout) as { checks: Check[] }).checks.find(({ name }) => name === "agent approvals");
}

describe("ari install --presence", () => {
  test("asks through Touch ID and then records the permission with its method", async () => {
    const result = await ari(repo, [...SETUP, "--json"], { env: touchId(repo, "accept") });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(askedReasons(repo)).toEqual([SETUP_REASON]);
    const shown = result.stderr.replace(/\s+/g, " ");
    expect(shown).toContain("Let agents start the approval dialog");
    expect(shown).toContain("only Touch ID");
    expect(shown).toContain("a key press in a terminal records no approval, answer or accepted contract");
    expect(shown).toContain("it still trusts commands where ari asks for that, as 'ari approve --config --yes' does");
    expect(shown).toContain("it can hide what it is and undo this, or run a program of its own");
    expect(shown).toContain("ari uninstall --presence");
    expect(permission()).toEqual({ method: "touch-id", publicKey: null, setAt: expect.any(String), v: 1 });
    expect(JSON.parse(result.stdout)).toEqual({
      agentApprovals: "on",
      changed: true,
      method: "touch-id",
      path: permissionPath(),
      setAt: expect.any(String),
    });
  });

  test("pins the security key that was touched and shows its fingerprint", async () => {
    const fixture = skSignerFixture(repo.parent, skKey("ed25519"));
    await repo.git("config", "--global", "gpg.format", "ssh");
    await repo.git("config", "--global", "user.signingkey", fixture.keyPath);
    await repo.git("config", "--global", "gpg.ssh.program", fixture.program);

    const result = await setUp();

    expect(askedReasons(repo)).toEqual([]);
    expect(result.stderr.replace(/\s+/g, " ")).toMatch(/a touch of your security key, sk-\S+ SHA256:\S+/);
    expect(permission()).toMatchObject({
      method: "key",
      publicKey: fixture.key.publicLine.split(" ").slice(0, 2).join(" "),
    });
  });

  test.each([
    ["n", "another key"],
    ["", "the end of the input"],
  ])("%j (%s) cancels the first question, before the key signs or Touch ID asks", async (stdin) => {
    const fixture = skSignerFixture(repo.parent, skKey("ed25519"));
    await repo.git("config", "--global", "gpg.format", "ssh");
    await repo.git("config", "--global", "gpg.ssh.program", fixture.program);
    const log = join(repo.parent, "sk-signed.log");
    const env = { ...touchId(repo, "accept"), [SK_LOG_VARIABLE]: log };

    const withTouchId = await ari(repo, SETUP, { env, stdin });
    await repo.git("config", "--global", "user.signingkey", fixture.keyPath);
    const withKey = await ari(repo, SETUP, { env, stdin });

    for (const result of [withTouchId, withKey]) {
      expect(result.exitCode, result.stderr).toBe(0);
      expect(result.stderr).toContain("Let agents start the approval dialog? [y/N]");
      expect(result.stderr).toContain("Not confirmed, so agents may still not start 'ari approve'");
    }
    expect(askedReasons(repo)).toEqual([]);
    expect(existsSync(log)).toBe(false);
    expect(permission()).toBeNull();
  });

  test("waits for no touch while an approval does", async () => {
    const lock = join(repo.parent, "home", ".ari", "confirm.lock");
    mkdirSync(dirname(lock), { recursive: true });
    writeFileSync(lock, `${process.pid}`);
    const result = await ari(repo, [...SETUP, "--json"], { env: touchId(repo, "accept") });
    expect(failure(result)._tag).toBe("PresenceBusy");
    expect(askedReasons(repo)).toEqual([]);
    expect(permission()).toBeNull();
  });

  test.each([
    ["another HOME", "elsewhere", "but this account's home is"],
    ["an account that the system does not know", "", "the system does not know the home directory"],
  ])("is refused with %s", async (_name, account, cause) => {
    const home = account === "" ? "" : join(repo.parent, account);
    const env = { ...touchId(repo, "accept"), [TEST_ACCOUNT_HOME_VARIABLE]: home };
    const result = await ari(repo, [...SETUP, "--json"], { env });
    expect(failure(result)._tag).toBe(OTHER_HOME);
    expect(failure(result).message).toContain(cause);
    expect(askedReasons(repo)).toEqual([]);
    expect(permission()).toBeNull();
  });

  test("a second time says since when, and asks nothing", async () => {
    await setUp();
    const before = permission();
    const again = await setUp();
    expect(again.stdout).toContain("Agents may start 'ari approve' since");
    expect(askedReasons(repo)).toHaveLength(1);
    expect(permission()).toEqual(before);
  });

  test("a cancelled dialog gives no permission", async () => {
    const result = await ari(repo, [...SETUP, "--json"], { env: touchId(repo, "cancel") });
    expect(failure(result)._tag).toBe("ApproveNotConfirmed");
    expect(failure(result).message).toContain("agents may still not start 'ari approve'");
    expect(permission()).toBeNull();
  });

  test.each<[string, string, () => Promise<AriResult>]>([
    ["without a terminal", "InstallPresenceNeedsTerminal", () => overPipes({})],
    ["inside ari run", "InsideRun", () => atTerminal({ ARI_RUN: "run-1" })],
    ["for an agent", "InstallPresenceForPeople", () => atTerminal(AGENT)],
    ["with only the key press left", "InstallPresenceUnavailable", () => atTerminal(touchId(repo, "unavailable"))],
  ])("is refused %s before anybody is asked", async (_name, tag, run) => {
    const result = await run();
    expect(result.exitCode).toBe(FAILURE_EXIT);
    expect(failure(result)._tag).toBe(tag);
    expect(askedReasons(repo)).toEqual([]);
    expect(permission()).toBeNull();
  });

  test.each([
    [...SETUP, "--yes"],
    [...SETUP, "--dry-run"],
    [...SETUP, "--signing"],
    [...SETUP, "--scope", "user"],
    [...SETUP, "--no-signing"],
    [...SETUP, "--yes=false"],
    [...UNDO, "--yes"],
    [...UNDO, "--no-yes"],
    [...UNDO, "--scope", "user"],
  ])("stands alone: %s %s %s", async (...argv) => {
    const result = await ari(repo, argv, { env: touchId(repo, "accept") });
    expect(result.exitCode).toBe(USAGE_EXIT);
    expect(result.stderr).toContain("--presence takes no other option");
    expect(permission()).toBeNull();
  });
});

describe("ari uninstall --presence and ari doctor", () => {
  test("the check follows the permission, and the undo asks nothing", async () => {
    expect(await doctorCheck()).toMatchObject({ detail: "off: only a person starts 'ari approve'", status: "ok" });
    await setUp();
    expect(await doctorCheck()).toMatchObject({ detail: expect.stringContaining("only Touch ID"), status: "ok" });

    const undone = await ariWithoutTerminal(repo, UNDO);

    expect(undone.stdout).toContain("Agents may no longer start 'ari approve'");
    expect(permission()).toBeNull();
    expect(askedReasons(repo)).toHaveLength(1);
    expect((await ariWithoutTerminal(repo, UNDO)).stdout).toContain("nothing changed");
    expect(await doctorCheck()).toMatchObject({ detail: expect.stringMatching(/^off/) });
  });

  test("the undo is refused for an agent, and the permission stays", async () => {
    await setUp();
    const result = await ariWithoutTerminal(repo, [...UNDO, "--json"], { env: AGENT });
    expect(result.exitCode).toBe(FAILURE_EXIT);
    expect(failure(result)._tag).toBe("InstallPresenceForPeople");
    expect(failure(result).message).toContain("the permission stays");
    expect(permission()).not.toBeNull();
  });

  test("the undo does not report success beside the file that counts", async () => {
    await setUp();
    const env = { [TEST_ACCOUNT_HOME_VARIABLE]: join(repo.parent, "elsewhere") };
    const result = await ariWithoutTerminal(repo, [...UNDO, "--json"], { env });
    expect(failure(result)._tag).toBe(OTHER_HOME);
    expect(permission()).not.toBeNull();
  });

  test("a file that cannot be read fails the check, stops the setup and goes away with the undo", async () => {
    storePermission('{"v":1,"method":"terminal"}');
    expect(await doctorCheck()).toMatchObject({ hint: "ari uninstall --presence", status: "fail" });
    const result = await ari(repo, [...SETUP, "--json"], { env: touchId(repo, "accept") });
    expect(failure(result)._tag).toBe("AgentPermissionInvalid");
    expect((await ariWithoutTerminal(repo, UNDO)).exitCode).toBe(0);
    expect(existsSync(permissionPath())).toBe(false);
  });
});

describe("approvals after the setup", () => {
  test("an agent opens the dialog, which quotes the text, and the touch records it", async () => {
    await setUp();
    const id = await blockedTask(repo);
    const code = await propose(repo, id, "--answer", 'Plain "text"\nwith \u201ca\uff02 second line');

    const result = await acceptOverPipes(repo, [code], { env: AGENT });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(askedReasons(repo).at(-1)).toBe(
      `answer the question of ari task "${id}": "Plain 'text'\\nwith 'a' second line"`,
    );
    expect(taskRecord(repo, id).question).toBeNull();
  });

  test("the dialog of several decisions quotes each text", async () => {
    await setUp();
    const { codes, first, second } = await proposedAnswers(repo);
    await acceptOverPipes(repo, codes, { env: AGENT });
    const reason = askedReasons(repo).at(-1) ?? "";
    expect(reason).toContain("record 2 ari decisions");
    expect(reason).toContain(`"${first}": "${FIRST_ANSWER}"`);
    expect(reason).toContain(`"${second}": "${SECOND_ANSWER}"`);
    expect(reason.length).toBeLessThanOrEqual(REASON_LIMIT);
  });

  test("the dialog for the configured commands names them", async () => {
    await setUp();
    untrustedCommands(repo);
    const code = await codeOf(repo, "config", null, UNTRUSTED);
    const result = await acceptOverPipes(repo, [code], { env: { ...AGENT, ...UNTRUSTED } });
    expect(result.exitCode, result.stderr).toBe(0);
    expect(askedReasons(repo).at(-1)).toContain("true {prompt}");
  });

  test("the dialog quotes a contract's reason and its new base", async () => {
    await setUp();
    const id = await featureTask(repo, featureContract(), { start: true });
    const base = (await repo.git("symbolic-ref", "--short", "HEAD")).trim();
    await repo.git("commit", "--quiet", "--allow-empty", "-m", "move on");
    const code = await propose(repo, id, "--contract", "--reason", "Rebased", "--onto", base);
    await acceptOverPipes(repo, [code], { env: AGENT });
    expect(askedReasons(repo).at(-1)).toBe(
      `accept the changed contract of ari task "${id}", base onto "${base}": "Rebased"`,
    );
  });

  test("a batch whose texts the dialog cannot quote is refused before anybody is asked", async () => {
    await setUp();
    const asked = askedReasons(repo).length;
    const { codes, ids } = await longProposals();

    const result = await acceptOverPipes(repo, codes, { env: AGENT });

    expect(failure(result)._tag).toBe(TOO_SMALL);
    expect(failure(result).hint).toBe("Accept fewer codes at once");
    expect(askedReasons(repo)).toHaveLength(asked);
    for (const [index, id] of ids.entries()) expect(recordIn(worktree(index), id).question).not.toBeNull();

    const fewer = await acceptOverPipes(repo, codes.slice(0, 2), { env: AGENT });

    expect(fewer.exitCode, fewer.stderr).toBe(0);
    const reason = askedReasons(repo).at(-1) ?? "";
    expect(reason.length).toBeLessThanOrEqual(REASON_LIMIT);
    expect(reason.match(/: "Answer \d/g)).toHaveLength(2);
  });

  test("more commands than the dialog can quote are left to ari approve --config", async () => {
    await setUp();
    manyCommands();
    const code = await codeOf(repo, "config", null, UNTRUSTED);
    const result = await acceptOverPipes(repo, [code], { env: { ...AGENT, ...UNTRUSTED } });
    expect(failure(result)._tag).toBe(TOO_SMALL);
    expect(failure(result).hint).toContain("'ari approve --config --yes'");
    expect(askedReasons(repo)).toHaveLength(1);
  });

  test("beside other decisions, the hint names the commands to leave out", async () => {
    await setUp();
    const id = await blockedTask(repo);
    const answer = await propose(repo, id, "--answer", "Plain");
    manyCommands();
    const trust = await codeOf(repo, "config", null, UNTRUSTED);

    const refused = await acceptOverPipes(repo, [answer, trust], { env: { ...AGENT, ...UNTRUSTED } });

    expect(failure(refused)._tag).toBe(TOO_SMALL);
    expect(failure(refused).hint).toStartWith(`Leave the commands to trust out (${trust}). A person reads`);
    expect(taskRecord(repo, id).status).toBe("blocked");
    const alone = await acceptOverPipes(repo, [answer], { env: { ...AGENT, ...UNTRUSTED } });
    expect(alone.exitCode, alone.stderr).toBe(0);
  });

  test("the screen says who wrote a text, also when nobody proposed it", async () => {
    const { codes, second, side } = await proposedAnswers(repo);
    await setUp();
    const proposed = await acceptOverPipes(repo, codes.slice(0, 1), { env: AGENT });
    const env = touchId(repo, "accept");
    const typed = await ariWithoutTerminal(repo, ["approve", second, "--answer", "Typed"], { cwd: side, env });
    expect(typed.exitCode, typed.stderr).toBe(0);
    expect(proposed.stderr).toMatch(/Written by +an agent\n/);
    expect(typed.stderr).toMatch(/Written by +whoever typed it into this command\n/);
  });

  test("an approval with another HOME than the account's is refused", async () => {
    await setUp();
    const id = await blockedTask(repo);
    const code = await propose(repo, id, "--answer", "Plain");
    const elsewhere = join(repo.parent, "elsewhere");
    mkdirSync(elsewhere);
    const env = { ...AGENT, HOME: elsewhere, [TEST_ACCOUNT_HOME_VARIABLE]: join(repo.parent, "home") };
    const result = await acceptOverPipes(repo, [code], { env });
    expect(failure(result)._tag).toBe("ApprovePresenceUnavailable");
    expect(taskRecord(repo, id).status).toBe("blocked");
  });

  test("a decision that another security key signs is refused, although the policy allows that key", async () => {
    const other = await signedByEither();
    const id = await blockedTask(repo);
    const code = await propose(repo, id, "--answer", "Plain");

    const forged = { ...AGENT, [SK_OTHER_KEY_VARIABLE]: writeOtherKey(repo.parent, other) };
    const refused = await acceptOverPipes(repo, [code], { env: forged });

    expect(failure(refused)._tag).toBe("ApprovePresenceMissing");
    expect(taskRecord(repo, id).status).toBe("blocked");
    expect((await acceptOverPipes(repo, [code], { env: AGENT })).exitCode).toBe(0);
    expect(taskRecord(repo, id).status).toBe("active");
  });

  test("a worktree with a signing key of its own stops the batch before any key is touched", async () => {
    const other = await signedByEither();
    const { codes, first, second, side } = await proposedAnswers(repo);
    const own = skSignerFixture(repo.parent, other, "side-key");
    await repo.git("config", "extensions.worktreeConfig", "true");
    await repo.git("-C", side, "config", "--worktree", "user.signingkey", own.keyPath);
    const log = join(repo.parent, "sk-signed.log");

    const refused = await acceptOverPipes(repo, codes, { env: { ...AGENT, [SK_LOG_VARIABLE]: log } });

    expect(failure(refused)._tag).toBe("ApprovePresenceUnavailable");
    expect(failure(refused).message).toContain(`(in ${side})`);
    expect(existsSync(log)).toBe(false);
    expect(taskRecord(repo, first).status).toBe("blocked");
    expect(recordIn(side, second).status).toBe("blocked");
  });

  test("without the setup the dialog keeps its short text", async () => {
    const id = await blockedTask(repo);
    await acceptOverPipes(repo, [await propose(repo, id, "--answer", "Plain")]);
    expect(askedReasons(repo)).toEqual([`answer the question of ari task "${id}"`]);
  });

  test("a key press records nothing until the undo", async () => {
    await setUp();
    const id = await blockedTask(repo);
    const argv = ["approve", id, "--answer", "Plain"];
    const refused = await ari(repo, [...argv, "--json"]);
    expect(failure(refused)._tag).toBe("ApprovePresenceUnavailable");
    expect(failure(refused).hint).toContain("ari uninstall --presence");
    expect(taskRecord(repo, id).status).toBe("blocked");

    await ariWithoutTerminal(repo, UNDO);

    expect((await ari(repo, argv)).exitCode).toBe(0);
    expect(taskRecord(repo, id).status).toBe("active");
  });
});

describe("an agent with a pseudo-terminal", () => {
  test("cannot press the key itself, without any setup", async () => {
    const id = await blockedTask(repo);
    const run = await inPty(repo, ["approve", id, "--answer", "Plain"], [], AGENT);
    expect(run.exitCode).toBe(FAILURE_EXIT);
    expect(run.transcript.replace(/\s+/g, " ")).toContain("CLAUDECODE shows that an agent started this command");
    expect(taskRecord(repo, id).status).toBe("blocked");
  });

  test("gets the list and no picker, so it types no text in the person's name", async () => {
    await blockedTask(repo);
    const run = await inPty(repo, ["approve"], [], { ...AGENT, ...touchId(repo, "accept") });
    expect(run.exitCode).toBe(0);
    expect(run.transcript).toContain("Which format?");
    expect(run.transcript).not.toContain("◆");
    expect(askedReasons(repo)).toEqual([]);
  });
});

describe("ari propose", () => {
  test("says that an agent may start the command only while the permission is on and outside ari run", async () => {
    const id = await blockedTask(repo);
    const file = (env = {}): Promise<AriResult> =>
      ariWithoutTerminal(repo, ["propose", id, "--answer", "Plain"], { env });
    const allowed = "an agent may start it";
    expect((await file()).stdout).not.toContain(allowed);
    await setUp();
    const { stdout } = await file();
    expect(stdout).toContain(accepting(await codeOf(repo, "answer", id)));
    expect(stdout).toContain(allowed);
    expect((await file({ ARI_RUN: "run-1" })).stdout).not.toContain(allowed);
  });
});

function manyCommands(): void {
  const agents = Array.from({ length: MANY_COMMANDS }, (_, index) => [
    `helper-${index}`,
    { command: [`helper-number-${index}-of-many`, "{prompt}"] },
  ]);
  repo.write(".ari/config.json", JSON.stringify({ agents: Object.fromEntries(agents) }));
}

function worktree(index: number): string {
  return index === 0 ? repo.root : join(repo.parent, `side-${index}`);
}

async function longProposals(): Promise<{ codes: string[]; ids: string[] }> {
  const ids: string[] = [];
  for (let index = 0; index < LONG_TITLES; index += 1) {
    ids.push(await featureTask(repo, featureContract({ title: `Part ${index} of a title that is quite long` })));
  }
  await repo.commitAll("ready tasks");
  const codes: string[] = [];
  for (const [index, id] of ids.entries()) {
    const root = worktree(index);
    if (index > 0) await repo.git("worktree", "add", "--quiet", root, "-b", `side-${index}`);
    await okIn(repo, root, ["task", id, "--start"]);
    await okIn(repo, root, ["task", id, "--block", "Which format?"]);
    codes.push(await propose(repo, id, "--answer", `Answer ${index} with a text that is quite long as well`));
  }
  return { codes, ids };
}

async function signedByEither(): Promise<SkKey> {
  const fixture = skSignerFixture(repo.parent, skKey("ed25519"));
  const other = skKey("ed25519");
  await repo.git("config", "--global", "gpg.format", "ssh");
  await repo.git("config", "--global", "user.signingkey", fixture.keyPath);
  await repo.git("config", "--global", "gpg.ssh.program", fixture.program);
  allowSigners(
    repo,
    [fixture.key, other].map((key) => `${SIGNER} namespaces="${NAMESPACE}" ${key.publicLine}`),
  );
  requireSigning(repo);
  await repo.commitAll("require signed decisions with a security key");
  await setUp();
  return other;
}

function overPipes(env: Record<string, string>): Promise<AriResult> {
  return ariWithoutTerminal(repo, [...SETUP, "--json"], { env: { ...touchId(repo, "accept"), ...env } });
}

function atTerminal(env: Record<string, string>): Promise<AriResult> {
  return ari(repo, [...SETUP, "--json"], { env: { ...touchId(repo, "accept"), ...env } });
}
