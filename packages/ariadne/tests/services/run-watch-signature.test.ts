import { describe, expect, test } from "bun:test";
import { chmodSync, renameSync } from "node:fs";
import { join } from "node:path";
import { canonical, runPaths } from "../../src/services/run-queue/paths";
import { signatureLines } from "../../src/services/run-watch/signature";
import { CONFIG_PATH } from "../../src/services/store";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { fixtureLease } from "../helpers/run-ledger";
import { WORKTREES } from "../helpers/run-queue";

const LEASED = "broken";
const ASIDE = ".aside";
const TRUST_VARIABLE = "ARI_TRUST_CONFIG";
const UNTRUSTED = "0";
const NO_PERMISSIONS = 0o000;

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

async function lines(): Promise<string[]> {
  const root = canonical(repo.root);
  return signatureLines({ branch: "ari/integration", diverged: false, paths: await runPaths(root), root });
}

describe("the watch signature over a task worktree that git cannot query", () => {
  test("records its HEAD as unreadable instead of throwing, and changes once the link is repaired", async () => {
    await repo.git("worktree", "add", "--quiet", "-b", `ari/task/${LEASED}`, join(WORKTREES, LEASED));
    fixtureLease(repo, LEASED, { fork: await repo.git("rev-parse", "HEAD"), state: "skipped" });
    const healthy = await lines();
    const admin = join(repo.root, ".git", "worktrees", LEASED);
    const aside = `${admin}${ASIDE}`;
    renameSync(admin, aside);

    const broken = await lines();

    expect(broken).toContain(`worktree ${LEASED} head unreadable`);
    expect(broken).toContain(`worktree ${LEASED} branch ${await repo.git("rev-parse", `ari/task/${LEASED}`)}`);
    expect(broken).not.toEqual(healthy);
    renameSync(aside, admin);
    expect(await lines()).toEqual(healthy);
  });
});

describe("the watch signature over a task worktree whose configuration cannot be read", () => {
  test("records it as unreadable and untrusted instead of throwing", async () => {
    await repo.git("worktree", "add", "--quiet", "-b", `ari/task/${LEASED}`, join(WORKTREES, LEASED));
    fixtureLease(repo, LEASED, { fork: await repo.git("rev-parse", "HEAD"), state: "skipped" });
    process.env[TRUST_VARIABLE] = UNTRUSTED;
    chmodSync(join(repo.root, WORKTREES, LEASED, CONFIG_PATH), NO_PERMISSIONS);

    const broken = await lines();

    expect(broken).toContain(`worktree ${LEASED} config unreadable`);
    expect(broken).toContain(`worktree ${LEASED} trusted false`);
  });
});
