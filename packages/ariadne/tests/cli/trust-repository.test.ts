import { beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ari, ariJson, expectOk } from "../helpers/cli";
import { createRepo, perTestRepo } from "../helpers/git-repo";
import { type ContractFields, contractText } from "../helpers/tasks";

type Report = { root: string; repository: string | null; state: string; sha256: string; action: string };
type Revoked = { action: string; environment: boolean; root: string; repository: string | null };

const UNTRUSTED = { ARI_TRUST_CONFIG: "0" };
const FEATURE = "src/feature.txt";
const SIMPLE: ContractFields = {
  checks: { feature: { run: `test -f ${FEATURE}` } },
  criteria: [{ checks: ["feature"], id: "AC-1", text: "The feature file exists" }],
  scope: ["src/**"],
  title: "Add the feature",
};

const repo = perTestRepo(() => createRepo({ initialise: false }));
let marker: string;

beforeEach(async () => {
  marker = join(repo.parent, "ran");
  repo.write("README.md", "# fixture\n");
  await repo.commitAll("base");
  await expectOk(repo, ["install"]);
  configureIn(repo.root, "builder");
  await repo.commitAll("config");
});

function configureIn(root: string, name: string): void {
  const path = join(root, ".ari", "config.json");
  const config = JSON.parse(readFileSync(path, "utf8"));
  const command = ["sh", "-c", `touch '${marker}'; mkdir -p src && touch ${FEATURE}`, name, "{prompt}"];
  config.agents = { builder: { command } };
  config.routing = { ...config.routing, default: "builder" };
  writeFileSync(path, JSON.stringify(config, null, 2));
}

function trustDirectory(): string {
  return join(repo.parent, "home", ".ari", "trust");
}

function legacyRecords(): string[] {
  const directory = trustDirectory();
  return existsSync(directory) ? readdirSync(directory).filter((name) => name.endsWith(".json")) : [];
}

function repositoryRecords(): string[] {
  const directory = join(trustDirectory(), "repositories");
  return existsSync(directory) ? readdirSync(directory).filter((name) => name.endsWith(".json")) : [];
}

async function status(cwd: string): Promise<Report> {
  return ariJson<Report>(repo, ["approve", "--config"], { cwd, env: UNTRUSTED });
}

async function trust(cwd: string): Promise<void> {
  const granted = await ari(repo, ["approve", "--config", "--yes"], { cwd, env: UNTRUSTED });
  expect(granted.exitCode).toBe(0);
}

async function revoke(cwd: string): Promise<Revoked> {
  return ariJson<Revoked>(repo, ["approve", "--config", "--revoke"], { cwd, env: UNTRUSTED });
}

async function linkedWorktree(name: string): Promise<string> {
  const path = join(repo.parent, name);
  await repo.git("worktree", "add", "--quiet", "-b", name, path);
  return path;
}

async function readiedTask(): Promise<string> {
  const created = await ariJson<{ id: string; contractPath: string }>(repo, ["task", "--new", SIMPLE.title]);
  repo.write(created.contractPath, contractText({ ...SIMPLE, pack: "basic" }));
  await repo.commitAll("contract");
  await expectOk(repo, ["task", created.id, "--ready"]);
  await repo.commitAll("ready");
  return created.id;
}

describe("trust that follows the repository", () => {
  test("a new worktree of a trusted repository is trusted with no step, and ari run there starts its agent", async () => {
    await readiedTask();
    await trust(repo.root);
    const worktree = await linkedWorktree("linked");

    expect(await status(worktree)).toMatchObject({ repository: join(repo.root, ".git"), state: "trusted" });
    const run = await ariJson<{ outcome: string }>(repo, ["run"], { cwd: worktree, env: UNTRUSTED });

    expect(run.outcome).toBe("done");
    expect(existsSync(marker)).toBe(true);
  });

  test("a worktree with other commands reports changed while the main checkout stays trusted", async () => {
    await trust(repo.root);
    const worktree = await linkedWorktree("linked");
    configureIn(worktree, "other-builder");

    expect((await status(worktree)).state).toBe("changed");
    expect((await status(repo.root)).state).toBe("trusted");
  });

  test("a separate clone is a separate repository and stays untrusted", async () => {
    await trust(repo.root);
    const clone = join(repo.parent, "clone");
    await repo.gitIn(repo.parent, "clone", "--quiet", repo.root, clone);

    expect(await status(clone)).toMatchObject({ repository: join(clone, ".git"), state: "untrusted" });
  });

  test("a grant in a linked worktree trusts the main checkout and writes both records", async () => {
    const worktree = await linkedWorktree("linked");

    await trust(worktree);

    expect((await status(repo.root)).state).toBe("trusted");
    expect(repositoryRecords()).toHaveLength(1);
    expect(legacyRecords()).toHaveLength(1);
  });

  test("a legacy record of the main checkout counts in a linked worktree with the same commands", async () => {
    await trust(repo.root);
    rmSync(join(trustDirectory(), "repositories"), { force: true, recursive: true });
    const worktree = await linkedWorktree("linked");

    expect((await status(worktree)).state).toBe("trusted");
  });
});

describe("revoking the trust of a repository", () => {
  test("removes only the current hash and keeps the commands trusted for another worktree", async () => {
    await trust(repo.root);
    const worktree = await linkedWorktree("linked");
    configureIn(worktree, "other-builder");
    await trust(worktree);

    const revoked = await revoke(repo.root);

    expect(revoked).toEqual({
      action: "revoked",
      environment: false,
      repository: join(repo.root, ".git"),
      root: repo.root,
    });
    expect((await status(repo.root)).state).toBe("changed");
    expect((await status(worktree)).state).toBe("trusted");
  });

  test("removes every hash when the configuration cannot be read", async () => {
    await trust(repo.root);
    const worktree = await linkedWorktree("linked");
    configureIn(worktree, "other-builder");
    await trust(worktree);
    const config = readFileSync(join(repo.root, ".ari", "config.json"), "utf8");
    repo.write(".ari/config.json", "{");

    expect((await revoke(repo.root)).action).toBe("revoked");

    repo.write(".ari/config.json", config);
    expect((await status(repo.root)).state).toBe("untrusted");
    expect((await status(worktree)).state).toBe("untrusted");
    expect(repositoryRecords()).toEqual([]);
    expect(legacyRecords()).toEqual([]);
  });

  test("a revoke in a linked worktree also ends the trust that the main checkout granted", async () => {
    await trust(repo.root);
    const worktree = await linkedWorktree("linked");

    expect((await revoke(worktree)).action).toBe("revoked");

    expect((await status(repo.root)).state).toBe("untrusted");
    expect((await status(worktree)).state).toBe("untrusted");
  });
});

describe("a checkout that only claims a trusted repository", () => {
  async function claimant(pointer: string): Promise<string> {
    const root = join(repo.parent, "claimant");
    mkdirSync(join(root, ".ari"), { recursive: true });
    writeFileSync(join(root, ".ari", "config.json"), repo.read(".ari/config.json"));
    writeFileSync(join(root, ".git"), `gitdir: ${pointer}\n`);
    return root;
  }

  test("counts no repository when its .git file points at another checkout's own .git", async () => {
    await trust(repo.root);
    const root = await claimant(join(repo.root, ".git"));

    expect(await status(root)).toMatchObject({ repository: null, state: "untrusted" });
  });

  test("counts no repository when its .git file borrows a linked worktree's git directory", async () => {
    await trust(repo.root);
    await linkedWorktree("linked");
    const root = await claimant(join(repo.root, ".git", "worktrees", "linked"));

    expect(await status(root)).toMatchObject({ repository: null, state: "untrusted" });
  });
});

describe("the environment opt-in", () => {
  test("ARI_TRUST_CONFIG=1 runs a new worktree's agent with no record and writes none", async () => {
    await readiedTask();
    const worktree = await linkedWorktree("linked");

    const run = await ariJson<{ outcome: string }>(repo, ["run"], { cwd: worktree, env: { ARI_TRUST_CONFIG: "1" } });

    expect(run.outcome).toBe("done");
    expect(legacyRecords()).toEqual([]);
    expect(repositoryRecords()).toEqual([]);
  });
});
