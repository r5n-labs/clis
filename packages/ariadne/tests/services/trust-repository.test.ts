import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { parseConfig } from "../../src/domain/config";
import { carryTrust } from "../../src/services/run-queue/worktree";
import { readConfig } from "../../src/services/store";
import { readTrustRecord, writeTrustRecord } from "../../src/services/trust/record";
import {
  addTrustedHash,
  MAX_TRUSTED_HASHES,
  removeTrustedHashes,
  repositoryRecordPath,
  TRUST_RECORD_MAX_BYTES,
  type TrustedHash,
  trustedHashes,
} from "../../src/services/trust/repository";
import { grantTrust, trustStatus } from "../../src/services/trust/status";
import { createRepo, type TestRepo } from "../helpers/git-repo";

const PRIVATE_MODE = 0o600;
const MODE_BITS = 0o777;
const BASE = { agents: { builder: { command: ["builder", "{prompt}"], roles: ["task", "review"] } } };

let repo: TestRepo;
let savedHome: string | undefined;
let repository: string;

beforeEach(async () => {
  repo = await createRepo();
  await repo.commitAll("base");
  savedHome = process.env.HOME;
  process.env.HOME = join(repo.parent, "home");
  repository = join(repo.root, ".git");
});

afterEach(() => {
  if (savedHome === undefined) delete process.env.HOME;
  else process.env.HOME = savedHome;
  repo.dispose();
});

function entry(index: number): TrustedHash {
  return { root: repo.root, sha256: index.toString(16).padStart(64, "0"), trustedAt: `2026-01-01T00:00:${index}Z` };
}

function writeRaw(value: unknown): void {
  const path = repositoryRecordPath(repository);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, typeof value === "string" ? value : JSON.stringify(value));
}

describe("the repository record", () => {
  test("is written atomically, privately and in the documented shape", () => {
    addTrustedHash(repository, entry(1));
    const path = repositoryRecordPath(repository);

    expect(dirname(path)).toBe(join(repo.parent, "home", ".ari", "trust", "repositories"));
    expect(statSync(path).mode & MODE_BITS).toBe(PRIVATE_MODE);
    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({ repository, trusted: [entry(1)], v: 1 });
    expect(existsSync(`${path}.lock`)).toBe(false);
  });

  test("keeps each hash once with the newest last", () => {
    addTrustedHash(repository, entry(1));
    addTrustedHash(repository, entry(2));
    const again = { ...entry(1), trustedAt: "2026-02-01T00:00:00Z" };
    addTrustedHash(repository, again);

    expect(trustedHashes(repository)).toEqual([entry(2), again]);
  });

  test(`keeps at most ${MAX_TRUSTED_HASHES} hashes and drops the oldest first`, () => {
    for (let index = 0; index <= MAX_TRUSTED_HASHES; index += 1) addTrustedHash(repository, entry(index));

    const kept = trustedHashes(repository);
    expect(kept).toHaveLength(MAX_TRUSTED_HASHES);
    expect(kept[0]).toEqual(entry(1));
    expect(kept.at(-1)).toEqual(entry(MAX_TRUSTED_HASHES));
  });

  test("removes one hash and keeps the rest, and deletes the file with the last one", () => {
    addTrustedHash(repository, entry(1));
    addTrustedHash(repository, entry(2));

    expect(removeTrustedHashes(repository, entry(1).sha256)).toBe(true);
    expect(removeTrustedHashes(repository, entry(1).sha256)).toBe(false);
    expect(trustedHashes(repository)).toEqual([entry(2)]);
    expect(removeTrustedHashes(repository, entry(2).sha256)).toBe(true);
    expect(existsSync(repositoryRecordPath(repository))).toBe(false);
  });

  test("removes every hash for null, and reports nothing when there is no record", () => {
    addTrustedHash(repository, entry(1));
    addTrustedHash(repository, entry(2));

    expect(removeTrustedHashes(repository, null)).toBe(true);
    expect(existsSync(repositoryRecordPath(repository))).toBe(false);
    expect(removeTrustedHashes(repository, null)).toBe(false);
  });

  test.each<[string, (own: string, hash: TrustedHash) => unknown]>([
    ["is not JSON", () => "{ broken"],
    ["has another version", (own, hash) => ({ repository: own, trusted: [hash], v: 2 })],
    ["has an unknown key", (own, hash) => ({ extra: true, repository: own, trusted: [hash], v: 1 })],
    ["names another repository", (_own, hash) => ({ repository: "/elsewhere/.git", trusted: [hash], v: 1 })],
    ["has an entry with an unknown key", (own, hash) => ({ repository: own, trusted: [{ ...hash, extra: 1 }], v: 1 })],
    [
      "has an entry without a hash",
      (own, hash) => ({ repository: own, trusted: [{ root: hash.root, trustedAt: hash.trustedAt }], v: 1 }),
    ],
  ])("reads a record that %s as no entries", (_label, record) => {
    writeRaw(record(repository, entry(1)));

    expect(trustedHashes(repository)).toEqual([]);
  });

  test("reads a record over the size cap as no entries", () => {
    writeRaw({ pad: "x".repeat(TRUST_RECORD_MAX_BYTES), repository, trusted: [entry(1)], v: 1 });
    expect(trustedHashes(repository)).toEqual([]);

    const valid = JSON.stringify({ repository, trusted: [entry(1)], v: 1 });
    writeRaw(`${valid}${" ".repeat(TRUST_RECORD_MAX_BYTES)}`);
    expect(trustedHashes(repository)).toEqual([]);
  });
});

describe("the trust status of a checkout", () => {
  test("is read synchronously with no git process", () => {
    const spawn = spyOn(Bun, "spawn");
    const spawnSync = spyOn(Bun, "spawnSync");
    try {
      const config = parseConfig(BASE);
      grantTrust(repo.root, config, trustStatus(repo.root, config));
      const status = trustStatus(repo.root, config);

      expect(status).toMatchObject({ repository, state: "trusted" });
      expect(spawn).not.toHaveBeenCalled();
      expect(spawnSync).not.toHaveBeenCalled();
    } finally {
      spawn.mockRestore();
      spawnSync.mockRestore();
    }
  });

  test("counts a legacy record alone, and a grant writes both records and deletes no legacy record", () => {
    const config = parseConfig(BASE);
    const status = trustStatus(repo.root, config);
    writeTrustRecord(repo.root, status.sha256);

    expect(trustStatus(repo.root, config).state).toBe("trusted");
    expect(trustedHashes(repository)).toEqual([]);

    grantTrust(repo.root, config, status);

    expect(trustedHashes(repository).map((item) => item.sha256)).toEqual([status.sha256]);
    expect(readTrustRecord(repo.root)?.sha256).toBe(status.sha256);
  });

  test("falls back to the legacy record alone in a directory without .git", () => {
    const plain = realpathSync(mkdtempSync(join(tmpdir(), "ari-plain-")));
    try {
      const config = parseConfig(BASE);
      const granted = grantTrust(plain, config, trustStatus(plain, config));

      expect(granted).toMatchObject({ repository: null, state: "trusted" });
      expect(trustStatus(plain, config)).toMatchObject({ repository: null, state: "trusted" });
      expect(readTrustRecord(plain)?.sha256).toBe(granted.sha256);
      expect(existsSync(join(repo.parent, "home", ".ari", "trust", "repositories"))).toBe(false);
    } finally {
      rmSync(plain, { force: true, recursive: true });
    }
  });
});

describe("carryTrust into a run worktree", () => {
  async function runWorktree(): Promise<string> {
    const config = JSON.parse(repo.read(".ari/config.json"));
    repo.write(".ari/config.json", JSON.stringify({ ...config, ...BASE }, null, 2));
    await repo.commitAll("agents");
    const worktree = join(repo.parent, "run-worktree");
    await repo.git("worktree", "add", "--quiet", "-b", "run", worktree);
    return worktree;
  }

  function trustFiles(): string[] {
    const directory = join(repo.parent, "home", ".ari", "trust");
    return existsSync(directory) ? readdirSync(directory, { recursive: true }).map(String).sort() : [];
  }

  test("is carried by a legacy record of the main checkout and writes or deletes no record", async () => {
    const worktree = await runWorktree();
    writeTrustRecord(repo.root, trustStatus(repo.root, readConfig(repo.root)).sha256);
    const before = trustFiles();

    expect(carryTrust(worktree)).toBe("carried");
    expect(trustFiles()).toEqual(before);
  });

  test.each<[string, string, boolean, ReturnType<typeof carryTrust>]>([
    ["trusted", "1", true, "carried"],
    ["trusted", "0", true, "carried"],
    ["untrusted", "1", false, "not-needed"],
    ["untrusted", "0", false, "waiting"],
  ])("returns %s worktrees under ARI_TRUST_CONFIG=%s as expected", async (_state, variable, trusted, expected) => {
    const worktree = await runWorktree();
    if (trusted) grantTrust(repo.root, readConfig(repo.root), trustStatus(repo.root, readConfig(repo.root)));
    process.env.ARI_TRUST_CONFIG = variable;
    const before = trustFiles();

    expect(carryTrust(worktree)).toBe(expected);
    expect(trustFiles()).toEqual(before);
  });
});
