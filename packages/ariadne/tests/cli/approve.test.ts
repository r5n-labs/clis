import { describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { ari, ariJson, expectOk, startedTask } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import type { ContractFields } from "../helpers/tasks";

type Failure = { error: { _tag: string; message: string; hint: string; exitCode: number } };

const UNTRUSTED = { env: { ARI_TRUST_CONFIG: "0" } };
const SEALED = 0o000;
const OPEN = 0o644;
const COMMANDS = JSON.stringify({ agents: { builder: { command: ["true", "{prompt}"] } } });
const FIELDS: ContractFields = {
  checks: { feature: { run: "test -f src/feature.txt" } },
  criteria: [{ checks: ["feature"], id: "AC-1", text: "The feature file exists" }],
  pack: "sdlc",
  scope: ["src/**"],
  title: "Add the feature",
};

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function trustRecords(): string[] {
  const directory = join(repo.parent, "home", ".ari", "trust");
  return existsSync(directory) ? readdirSync(directory).filter((name) => name.endsWith(".json")) : [];
}

async function usageError(args: readonly string[]): Promise<Failure["error"]> {
  const result = await ari(repo, [...args, "--json"]);
  expect(result.exitCode, `ari ${args.join(" ")}`).toBe(2);
  const { error } = JSON.parse(result.stdout) as Failure;
  expect(error.hint.length).toBeGreaterThan(0);
  return error;
}

describe("ari approve", () => {
  test("<id> approves the current stage and keeps its automatic snapshot", async () => {
    const id = await startedTask(repo, FIELDS);

    const approved = await ariJson<Record<string, unknown>>(repo, ["approve", id]);

    expect(approved).toMatchObject({ by: "Ari Tester", id, stage: "design" });
    expect(Object.keys(approved).sort()).toEqual(["by", "id", "snapshot", "stage"]);
  });

  test("<id> --answer resumes a blocked task, records the decision entry and prints the old resolve document", async () => {
    const id = await startedTask(repo, FIELDS);
    await expectOk(repo, ["task", id, "--block", "Which format?"]);

    const answered = await ariJson<{ id: string; knowledgeId: string; status: string }>(repo, [
      "approve",
      id,
      "--answer",
      "Plain text",
    ]);

    expect(Object.keys(answered).sort()).toEqual(["id", "knowledgeId", "status"]);
    expect(answered).toMatchObject({ id, status: "active" });
    expect(repo.read(`.ari/knowledge/${answered.knowledgeId}.md`)).toContain("Plain text");
  });

  test("<id> --answer writes no decision entry when it cannot update the record", async () => {
    const id = await startedTask(repo, FIELDS);
    await expectOk(repo, ["task", id, "--block", "Which format?"]);
    const lock = join(repo.root, ".git", "ari", "locks", `${id}.lock`);
    mkdirSync(dirname(lock), { recursive: true });
    writeFileSync(lock, `${process.pid}`);

    const answered = await ari(repo, ["approve", id, "--answer", "Plain text"]);
    rmSync(lock);

    expect(answered.exitCode).toBe(1);
    expect(answered.stderr).toContain(`Another ari process is still changing task "${id}"`);
    expect(
      existsSync(join(repo.root, ".ari", "knowledge")) ? readdirSync(join(repo.root, ".ari", "knowledge")) : [],
    ).toEqual([]);
    expect(JSON.parse(repo.read(`.ari/tasks/${id}.json`))).toMatchObject({ status: "blocked" });
  });

  test("<id> --answer keeps the answer out of the notes that the sleep pass offers to promote", async () => {
    const id = await startedTask(repo, { ...FIELDS, pack: "basic" });
    await expectOk(repo, ["task", id, "--block", "Which format?"]);
    await expectOk(repo, ["approve", id, "--answer", "Plain text"]);
    repo.write("src/feature.txt", "done\n");
    await expectOk(repo, ["done"]);

    const preview = await ariJson<{ candidates: { notes: unknown[] } }>(repo, ["memory", "--sleep", "--dry-run"]);

    expect(JSON.parse(repo.read(`.ari/tasks/${id}.json`)).notes).toEqual([
      expect.objectContaining({ promoted: true, text: "Plain text" }),
    ]);
    expect(preview.candidates.notes).toEqual([]);
  });

  test("<id> --contract --reason re-freezes a changed contract and prints the old amend document", async () => {
    const id = await startedTask(repo, FIELDS);
    repo.write(`.ari/tasks/${id}.md`, repo.read(`.ari/tasks/${id}.md`).replace('"src/**"', '"src/**","docs/**"'));
    const check = await ariJson<{ contractChanged: boolean }>(repo, ["check"]);
    expect(check.contractChanged).toBe(true);

    const accepted = await ariJson<Record<string, unknown>>(repo, [
      "approve",
      id,
      "--contract",
      "--reason",
      "Document it too",
    ]);

    expect(Object.keys(accepted).sort()).toEqual(["base", "id", "reason", "status"]);
    expect(accepted).toMatchObject({ id, reason: "Document it too", status: "active" });
    expect((await ariJson<{ contractChanged: boolean }>(repo, ["check"])).contractChanged).toBe(false);
  });

  test("--config shows, --yes grants and --revoke revokes the trust in the configured commands", async () => {
    repo.write(".ari/config.json", COMMANDS);

    const shown = await ari(repo, ["approve", "--config", "--json"], UNTRUSTED);
    expect(shown.exitCode).toBe(1);
    expect(JSON.parse(shown.stdout)).toMatchObject({ action: "none", state: "untrusted" });

    const granted = await ari(repo, ["approve", "--config", "--yes", "--json"], UNTRUSTED);
    expect(granted.exitCode).toBe(0);
    expect(JSON.parse(granted.stdout)).toMatchObject({ action: "trusted", state: "trusted" });
    expect(trustRecords()).toHaveLength(1);

    const revoked = await ariJson<object>(repo, ["approve", "--config", "--revoke"], UNTRUSTED);
    expect(revoked).toEqual({
      action: "revoked",
      environment: false,
      repository: join(repo.root, ".git"),
      root: repo.root,
    });
    expect(trustRecords()).toEqual([]);
  });

  test("--config --revoke removes the record when .ari/ is missing or its configuration cannot be read", async () => {
    repo.write(".ari/config.json", COMMANDS);
    await expectOk(repo, ["approve", "--config", "--yes"]);
    const config = join(repo.root, ".ari/config.json");
    chmodSync(config, SEALED);
    try {
      expect(await ariJson<object>(repo, ["approve", "--config", "--revoke"])).toMatchObject({ action: "revoked" });
    } finally {
      chmodSync(config, OPEN);
    }
    expect(trustRecords()).toEqual([]);

    await expectOk(repo, ["approve", "--config", "--yes"]);
    repo.write(".ari/config.json", "{");
    expect(await ariJson<object>(repo, ["approve", "--config", "--revoke"])).toMatchObject({ action: "revoked" });

    repo.write(".ari/config.json", COMMANDS);
    await expectOk(repo, ["approve", "--config", "--yes"]);
    rmSync(join(repo.root, ".ari"), { force: true, recursive: true });
    expect(await ariJson<object>(repo, ["approve", "--config", "--revoke"])).toEqual({
      action: "revoked",
      environment: true,
      repository: join(repo.root, ".git"),
      root: repo.root,
    });
    expect(trustRecords()).toEqual([]);
  });

  test.each([
    [
      "--answer and --contract",
      ["approve", "x", "--answer", "A", "--contract"],
      "--answer and --contract exclude each other",
    ],
    ["--config and --answer", ["approve", "--config", "--answer", "A"], "--answer and --config exclude each other"],
    ["--config with an id", ["approve", "x", "--config"], "--config takes no task id"],
    ["--contract without --reason", ["approve", "x", "--contract"], "--contract needs --reason"],
    ["--reason without --contract", ["approve", "x", "--reason", "Why"], "--reason applies only with --contract"],
    ["--onto without --contract", ["approve", "x", "--onto", "main"], "--onto applies only with --contract"],
    ["--yes without --config", ["approve", "x", "--yes"], "--yes applies only with --config"],
    ["--revoke without --config", ["approve", "--revoke"], "--revoke applies only with --config"],
    ["--yes with --revoke", ["approve", "--config", "--yes", "--revoke"], "--yes and --revoke conflict"],
    ["an empty answer", ["approve", "x", "--answer", " "], "--answer needs a non-empty text"],
    ["a missing id for --answer", ["approve", "--answer", "A"], "ari approve needs a task id"],
    ["a missing id for --contract", ["approve", "--contract", "--reason", "Why"], "ari approve needs a task id"],
  ])("%s is a usage error with a hint", async (_name, args, message) => {
    expect((await usageError(args)).message).toContain(message);
  });

  test("a missing id names the form of the mode that was asked for", async () => {
    expect((await usageError(["approve", "--answer", "A"])).hint).toContain("ari approve <id> --answer <text>");
    expect((await usageError(["approve", "--contract", "--reason", "R"])).hint).toContain(
      "ari approve <id> --contract --reason <text>",
    );
  });
});
