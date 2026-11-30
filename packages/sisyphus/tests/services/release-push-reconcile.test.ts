import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { ReleaseOrchestrator } from "../../src/services/ReleaseOrchestrator";
import { ReleaseLedger } from "../../src/services/release-ledger";
import {
  type Fixture,
  gitText,
  makeConfig,
  makePackage,
  makePendingStone,
  RELEASE_TAG,
  recordReleaseCommit,
  setupReleaseFixture,
} from "../helpers/release-orchestrator";

const EXECUTABLE_MODE = 0o755;

function rejectEveryPush(root: string): void {
  const hooksDirectory = join(root, ".git/no-hooks");
  const hookPath = join(hooksDirectory, "pre-push");
  mkdirSync(hooksDirectory, { recursive: true });
  writeFileSync(hookPath, "#!/bin/sh\nexit 1\n");
  chmodSync(hookPath, EXECUTABLE_MODE);
}

describe.each([false, true])("interrupted branch pushes with tags=%s", (tags) => {
  const originalCwd = process.cwd();
  const plannedRefs = tags ? ["refs/heads/main", `refs/tags/${RELEASE_TAG}`] : ["refs/heads/main"];
  let fixture: Fixture;
  let releaseCommit: string;
  let baseCommit: string;
  let ledger: ReleaseLedger;

  beforeEach(async () => {
    fixture = await setupReleaseFixture(false);
    process.chdir(fixture.root);
    baseCommit = await gitText(fixture.root, ["rev-parse", "HEAD"]);
    await Bun.$`git commit -q --allow-empty -m release`.quiet();
    releaseCommit = await gitText(fixture.root, ["rev-parse", "HEAD"]);
    ledger = await ReleaseLedger.create({
      options: {
        changelog: false,
        createRelease: false,
        dryRun: false,
        npm: false,
        npmTag: "latest",
        publishOnly: true,
        push: true,
        tags,
      },
      packages: [makePackage()],
      stones: [makePendingStone()],
    });
    await recordReleaseCommit(ledger, fixture.root, releaseCommit);
    await ledger.configurePush(
      "origin",
      { canonicalUrl: pathToFileURL(fixture.remote).href },
      plannedRefs.map((ref) => ({ destination: ref, oid: releaseCommit, source: ref })),
    );
    await ledger.setPhase("local-ready");
    await ledger.markPush("started");
  });

  afterEach(() => {
    process.chdir(originalCwd);
    rmSync(fixture.root, { force: true, recursive: true });
    rmSync(fixture.remote, { force: true, recursive: true });
  });

  test("retries an interrupted push while the remote remains at an ancestor", async () => {
    await ReleaseOrchestrator.resume(makeConfig(fixture.root));

    expect(await gitText(fixture.root, ["ls-remote", fixture.remote, "refs/heads/main"])).toContain(releaseCommit);
    expect(await ReleaseLedger.loadActive()).toBeNull();
  });

  test("retries a push whose remote branch was never created", async () => {
    await Bun.$`git --git-dir ${fixture.remote} update-ref -d refs/heads/main`.quiet();

    await ReleaseOrchestrator.resume(makeConfig(fixture.root));

    for (const ref of plannedRefs) {
      expect(await gitText(fixture.root, ["ls-remote", fixture.remote, ref])).toContain(releaseCommit);
    }
    expect(await ReleaseLedger.loadActive()).toBeNull();
  });

  test("completes without pushing again when every planned ref is already at the recorded oid", async () => {
    await Bun.$`git push -q origin ${plannedRefs.map((ref) => `${releaseCommit}:${ref}`)}`.quiet();
    rejectEveryPush(fixture.root);

    await ReleaseOrchestrator.resume(makeConfig(fixture.root));

    for (const ref of plannedRefs) {
      expect(await gitText(fixture.root, ["ls-remote", fixture.remote, ref])).toContain(releaseCommit);
    }
    expect(await ReleaseLedger.loadActive()).toBeNull();
  });

  test("recognises a successful push after another checkout advances the remote branch", async () => {
    await Bun.$`git push origin HEAD`.quiet();
    const other = join(fixture.root, ".git/other-checkout");
    await Bun.$`git clone -q --branch main ${fixture.remote} ${other}`.quiet();
    await Bun.$`git -c user.name=Test -c user.email=test@example.com -c commit.gpgsign=false commit --allow-empty -qm next`
      .cwd(other)
      .quiet();
    await Bun.$`git push origin HEAD`.cwd(other).quiet();
    const advanced = await gitText(other, ["rev-parse", "HEAD"]);

    await ReleaseOrchestrator.resume(makeConfig(fixture.root));

    expect(await gitText(fixture.root, ["ls-remote", fixture.remote, "refs/heads/main"])).toContain(advanced);
    expect(await gitText(fixture.root, ["rev-parse", "HEAD"])).toBe(releaseCommit);
    expect(await ReleaseLedger.loadActive()).toBeNull();
  });

  test("records a push to a divergent remote branch as not applied and keeps the recovery ledger", async () => {
    const other = join(fixture.root, ".git/other-checkout");
    await Bun.$`git clone -q --branch main ${fixture.remote} ${other}`.quiet();
    expect(await gitText(other, ["rev-parse", "HEAD"])).toBe(baseCommit);
    await Bun.$`git -c user.name=Test -c user.email=test@example.com -c commit.gpgsign=false commit --allow-empty -qm divergent`
      .cwd(other)
      .quiet();
    await Bun.$`git push origin HEAD`.cwd(other).quiet();
    const divergent = await gitText(other, ["rev-parse", "HEAD"]);

    await expect(ReleaseOrchestrator.resume(makeConfig(fixture.root))).rejects.toThrow(
      "Remote refs diverged from the release: refs/heads/main; no release ref reached origin",
    );

    expect(await gitText(fixture.root, ["ls-remote", fixture.remote, "refs/heads/main"])).toContain(divergent);
    const active = await ReleaseLedger.loadActive();
    expect(active?.data.operations.push?.state).toBe("pending");
    expect(active?.hasExternalProgress()).toBe(false);
  });

  test.skipIf(!tags)("records a conflicting remote tag as not applied without pushing the pending branch", async () => {
    await Bun.$`git --git-dir ${fixture.remote} update-ref ${`refs/tags/${RELEASE_TAG}`} ${baseCommit}`.quiet();

    await expect(ReleaseOrchestrator.resume(makeConfig(fixture.root))).rejects.toThrow(
      `Remote refs diverged from the release: refs/tags/${RELEASE_TAG}; no release ref reached origin`,
    );

    expect(await gitText(fixture.root, ["ls-remote", fixture.remote, "refs/heads/main"])).toContain(baseCommit);
    expect(await gitText(fixture.root, ["ls-remote", fixture.remote, `refs/tags/${RELEASE_TAG}`])).toContain(
      baseCommit,
    );
    expect((await ReleaseLedger.loadActive())?.data.operations.push?.state).toBe("pending");
  });

  test("keeps a started push that partly reached the remote out of abort", async () => {
    await Bun.$`git push -q origin ${`${releaseCommit}:refs/heads/main`}`.quiet();
    if (tags)
      await Bun.$`git --git-dir ${fixture.remote} update-ref ${`refs/tags/${RELEASE_TAG}`} ${baseCommit}`.quiet();

    await expect(ReleaseOrchestrator.abort()).rejects.toThrow("already performed external operations");

    expect((await ReleaseLedger.loadActive())?.data.operations.push?.state).toBe("started");
  });

  test("aborts a started push that never reached the remote", async () => {
    const other = join(fixture.root, ".git/other-checkout");
    await Bun.$`git clone -q --branch main ${fixture.remote} ${other}`.quiet();
    await Bun.$`git -c user.name=Test -c user.email=test@example.com -c commit.gpgsign=false commit --allow-empty -qm divergent`
      .cwd(other)
      .quiet();
    await Bun.$`git push origin HEAD`.cwd(other).quiet();

    const outcome = await ReleaseOrchestrator.abort();

    expect(outcome.ledger.id).toBe(ledger.id);
    expect(await ReleaseLedger.loadActive()).toBeNull();
  });
});
