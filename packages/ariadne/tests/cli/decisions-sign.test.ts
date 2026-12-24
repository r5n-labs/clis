import { describe, expect, test } from "bun:test";
import { chmodSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { unwrapped } from "../helpers/approve-prompt";
import type { AriResult } from "../helpers/cli";
import { expectOk } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import {
  allowSigners,
  approveDesign,
  decide,
  designPath,
  entryAt,
  expectDecided,
  FLOW_TIMEOUT_MS,
  makeKey,
  payloadOf,
  requireSigning,
  SIGNER,
  SIGNERS_PATH,
  sdlcTask,
  signaturesOf,
  signerLine,
  signingKey,
  signingRepo,
  verifiesWith,
} from "../helpers/signing";
import { SEED, short } from "../helpers/verify";
import { LONG_DESIGN, recordOf } from "../helpers/verify-forge";

type ErrorDocument = { error: { _tag: string; message: string; hint: string } };
type Refusal = { exitCode: number; tag: string; message: string; unchanged: boolean };

const EXECUTABLE_MODE = 0o755;
const QUESTION = "Which store keeps the sessions?";
const ANSWER = "The database keeps them";
const REASON = "Widen the scope to the docs";
const WIDE_SCOPE = 'scope: ["src/**","docs/**"]';
const PACKAGE = join(import.meta.dir, "..", "..");
const REPOSITORY = join(PACKAGE, "..", "..");

const repo = perTestRepo(() => seededRepo(SEED));

function failure(result: AriResult): ErrorDocument["error"] {
  return (JSON.parse(result.stdout) as ErrorDocument).error;
}

function recordText(id: string): string {
  return repo.read(`.ari/tasks/${id}.json`);
}

function baseOf(id: string): string {
  return recordOf(repo, id).base ?? "";
}

function knowledgeFiles(): string[] {
  const directory = join(repo.root, ".ari", "knowledge");
  return existsSync(directory) ? readdirSync(directory).sort() : [];
}

function widenScope(id: string): void {
  const path = `.ari/tasks/${id}.md`;
  repo.write(path, repo.read(path).replace(/^scope: .*$/m, WIDE_SCOPE));
}

function script(name: string, body: string): string {
  const path = join(repo.parent, name);
  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, EXECUTABLE_MODE);
  return path;
}

async function globalConfig(key: string, value: string): Promise<void> {
  await repo.git("config", "--file", join(repo.parent, "gitconfig"), key, value);
}

async function signedTask(): Promise<string> {
  await signingRepo(repo);
  await repo.commitAll("require signed decisions");
  const id = await sdlcTask(repo);
  repo.write(designPath(id), LONG_DESIGN);
  return id;
}

async function refusal(id: string, args: readonly string[]): Promise<Refusal> {
  const before = recordText(id);
  const knowledge = knowledgeFiles().join("\n");
  const result = await decide(repo, [...args, "--json"]);
  const { _tag, message } = failure(result);
  const unchanged = recordText(id) === before && knowledgeFiles().join("\n") === knowledge;
  return { exitCode: result.exitCode, message, tag: _tag, unchanged };
}

function refused(tag: string, message: string): Record<keyof Refusal, unknown> {
  return { exitCode: 1, message: expect.stringContaining(message), tag, unchanged: true };
}

describe("ari approve with decisions.signing required", () => {
  test(
    "signs a stage approval, an answer and an accepted contract, and each signature verifies",
    async () => {
      const key = await makeKey(repo, "person");
      await signingKey(repo, key);
      allowSigners(repo, [signerLine(key, SIGNER, 'namespaces="ari-decision"')]);
      requireSigning(repo);
      await repo.commitAll("require signed decisions");
      const id = await sdlcTask(repo);

      repo.write(designPath(id), LONG_DESIGN);
      const approved = await expectDecided(repo, ["approve", id]);
      await expectOk(repo, ["task", id, "--block", QUESTION]);
      await expectDecided(repo, ["approve", id, "--answer", ANSWER]);
      widenScope(id);
      await expectDecided(repo, ["approve", id, "--contract", "--reason", REASON]);

      const record = recordOf(repo, id);
      const entries = signaturesOf(record);
      const signers = repo.read(SIGNERS_PATH);
      expect(unwrapped(approved.stderr)).toContain(
        unwrapped(`and the key ssh-ed25519 ${key.fingerprint} as ${SIGNER}.`),
      );
      expect(unwrapped(approved.stderr)).toMatch(/SignatureSignitwith\/\S*ssh-keygenandthekey/);
      expect(entries.map((entry) => entry.kind)).toEqual(["stage", "answer", "contract"]);
      for (const entry of entries) {
        const payload = payloadOf(entry);
        const event = record.history[payload.index];
        expect(entry.signer).toBe(SIGNER);
        expect(event?.at).toBe(entry.at);
        expect(payload).toMatchObject({ at: entry.at, kind: entry.kind, signer: SIGNER, task: id, v: 1 });
        expect(await verifiesWith(repo, signers, entry)).toBe(true);
      }
      expect(record.history[payloadOf(entryAt(record, 0)).index]?.type).toBe("approved");
      expect(payloadOf(entryAt(record, 1))).toMatchObject({ blockedAt: expect.any(String), by: null });
      expect(payloadOf(entryAt(record, 2))).toMatchObject({
        contractHash: record.contractHash,
        previousBase: record.base,
      });
    },
    FLOW_TIMEOUT_MS,
  );

  test("refuses without gpg.format ssh, a key file or its public key, and records nothing", async () => {
    const id = await signedTask();
    const key = join(repo.parent, "person");

    await repo.git("config", "--unset", "gpg.format");
    const noFormat = await refusal(id, ["approve", id]);
    await repo.git("config", "gpg.format", "ssh");
    await repo.git("config", "user.signingkey", join(repo.parent, "missing"));
    const noKey = await refusal(id, ["approve", id]);
    await repo.git("config", "user.signingkey", key);
    rmSync(`${key}.pub`);
    const noPublicKey = await refusal(id, ["approve", id]);

    expect(noFormat).toMatchObject(refused("DecisionSigningUnavailable", "gpg.format is not ssh"));
    expect(noKey).toMatchObject(refused("DecisionSigningUnavailable", "does not exist"));
    expect(noPublicKey).toMatchObject(
      refused(
        "DecisionSigningUnavailable",
        `the public key ${key}.pub does not exist; ari shows its fingerprint before it signs`,
      ),
    );
  });

  test("refuses a gpg.ssh.program from the repository's git config but uses a global one", async () => {
    const id = await signedTask();
    const log = join(repo.parent, "program.log");
    const wrapper = script("signer", `echo "$@" >> '${log}'\nexec ssh-keygen "$@"`);

    await repo.git("config", "gpg.ssh.program", wrapper);
    const local = await refusal(id, ["approve", id]);
    await repo.git("config", "--unset", "gpg.ssh.program");
    await globalConfig("gpg.ssh.program", wrapper);
    const approved = await expectDecided(repo, ["approve", id]);

    expect(local).toMatchObject(
      refused(
        "DecisionSigningUnavailable",
        "gpg.ssh.program is set in the local git config; set it only in your global or system git config",
      ),
    );
    expect(unwrapped(approved.stderr)).toContain(unwrapped(`Sign it with ${wrapper} and the key`));
    expect(readFileSync(log, "utf8")).toContain("-Y sign -n ari-decision -f");
    expect(signaturesOf(recordOf(repo, id))).toHaveLength(1);
  });

  test("refuses a key that the allowed signers do not list, and a program that fails", async () => {
    const id = await signedTask();
    const other = await makeKey(repo, "other");

    await repo.git("config", "user.signingkey", other.path);
    const unlisted = await refusal(id, ["approve", id]);
    await repo.git("config", "user.signingkey", join(repo.parent, "person"));
    await globalConfig("gpg.ssh.program", script("broken", "echo 'touch the key' >&2\nexit 1"));
    const broken = await refusal(id, ["approve", id]);

    expect(unlisted).toMatchObject(refused("DecisionSignerNotAllowed", `your signing key ${other.fingerprint}`));
    expect(broken).toMatchObject(refused("DecisionSigningFailed", "could not sign the decision: touch the key"));
  });

  test("refuses an answer and a contract that cannot be signed, and creates no knowledge entry", async () => {
    const id = await signedTask();
    await expectOk(repo, ["task", id, "--block", QUESTION]);
    await repo.git("config", "--unset", "gpg.format");

    const answer = await refusal(id, ["approve", id, "--answer", ANSWER]);
    widenScope(id);
    const contract = await refusal(id, ["approve", id, "--contract", "--reason", REASON]);

    expect(answer).toMatchObject(refused("DecisionSigningUnavailable", "gpg.format"));
    expect(contract).toMatchObject(
      refused(
        "DecisionSigningUnavailable",
        `decisions.signing is required by the base commit ${short(baseOf(id))}, but git cannot sign with SSH here`,
      ),
    );
  });

  test("signs with a key:: literal whose private half is in ssh-agent", async () => {
    const id = await signedTask();
    const socket = join(repo.parent, "agent.sock");
    const agent = Bun.spawn(["ssh-agent", "-D", "-a", socket], { env: repo.env, stderr: "ignore", stdout: "ignore" });
    try {
      for (let wait = 0; wait < 50 && !existsSync(socket); wait += 1) await Bun.sleep(100);
      const env = { ...repo.env, SSH_AUTH_SOCK: socket };
      const added = Bun.spawnSync(["ssh-add", "-q", join(repo.parent, "person")], { env });
      expect(added.exitCode).toBe(0);
      const literal = readFileSync(join(repo.parent, "person.pub"), "utf8").trim();
      await repo.git("config", "user.signingkey", `key::${literal}`);
      rmSync(join(repo.parent, "person"));

      const result = await decide(repo, ["approve", id], { env: { SSH_AUTH_SOCK: socket } });

      expect(result.exitCode).toBe(0);
      expect(await verifiesWith(repo, repo.read(SIGNERS_PATH), entryAt(recordOf(repo, id), 0))).toBe(true);
    } finally {
      agent.kill();
    }
  });

  test("signs nothing and writes no signatures key when signing is off", async () => {
    const id = await sdlcTask(repo);
    await approveDesign(repo, id);

    expect(recordOf(repo, id).approvals).toHaveLength(1);
    expect(recordText(id)).not.toContain('"signatures"');
  });

  test("follows a base commit that requires signing although the working tree turned it off", async () => {
    await signingRepo(repo);
    await repo.commitAll("require signed decisions");
    const id = await sdlcTask(repo);
    repo.write(designPath(id), LONG_DESIGN);
    requireSigning(repo, "off");
    await repo.git("config", "--unset", "gpg.format");

    const result = await refusal(id, ["approve", id]);

    expect(result).toMatchObject(
      refused("DecisionSigningUnavailable", `decisions.signing is required by the base commit ${short(baseOf(id))}`),
    );
  });
});

describe("the documentation of signed decisions", () => {
  const reference = readFileSync(join(PACKAGE, "docs", "reference.md"), "utf8");
  const design = readFileSync(join(PACKAGE, "docs", "design.md"), "utf8");
  const readme = readFileSync(join(PACKAGE, "README.md"), "utf8");
  const security = readFileSync(join(REPOSITORY, "SECURITY.md"), "utf8");
  const agents = readFileSync(join(PACKAGE, "AGENTS.md"), "utf8");

  test.each([
    ["the namespace", "ari-decision"],
    ["the allowed signers file", ".ari/allowed_signers"],
    ["the configuration key", "decisions.signing"],
    ["revocation", "valid-before"],
    ["the OpenSSH version", "OpenSSH 8.8"],
    ["the upgrade rule", "ari 0.10"],
    ["the local gate", "early feedback"],
    ["user presence", "sk-"],
    ["turning signing on between tasks", "between tasks"],
  ])("names %s in the reference, the design, the README and SECURITY.md", (_label, phrase) => {
    for (const text of [reference, design, readme, security]) expect(text).toContain(phrase);
  });

  test.each([
    "DecisionSigningUnavailable",
    "DecisionSigningFailed",
    "DecisionSignerNotAllowed",
    "DecisionUnsigned",
    "DecisionVerifierUnavailable",
  ])("names the error tag %s in the reference and SECURITY.md", (tag) => {
    expect(reference).toContain(tag);
    expect(security).toContain(tag);
  });

  test("names services/decisions/ and the verifier rule in the package guide", () => {
    expect(agents).toContain("services/decisions/");
    expect(agents).toContain("gpg.ssh.program");
  });
});
