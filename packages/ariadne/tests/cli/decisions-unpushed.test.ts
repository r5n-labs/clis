import { describe, expect, test } from "bun:test";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import {
  allowSigners,
  finishSigned,
  makeKey,
  sdlcTask,
  signerLine,
  signingKey,
  signingRepo,
  type TestKey,
} from "../helpers/signing";
import { rewriteRecord, SEED, verifyIn, withOrigin } from "../helpers/verify";

const NOTE_AT = "2026-12-01T00:00:00.000Z";

const repo = perTestRepo(() => seededRepo(SEED));

async function featureWork(): Promise<TestKey> {
  const first = await signingRepo(repo);
  await repo.commitAll("require signed decisions");
  await withOrigin(repo);
  await repo.git("checkout", "--quiet", "-b", "feature");
  repo.write("notes/feature.txt", "feature work\n");
  await repo.commitAll("feature work");
  return first;
}

async function upstreamSignedByNewKey(first: TestKey): Promise<string> {
  await repo.git("checkout", "--quiet", "main");
  const second = await makeKey(repo, "rotated");
  allowSigners(repo, [signerLine(first), signerLine(second)]);
  await repo.commitAll("list the person's new key");
  await signingKey(repo, second);
  const id = await sdlcTask(repo);
  await finishSigned(repo, id);
  await repo.commitAll(`finish ${id}`);
  await repo.git("push", "--quiet", "origin", "main");
  await repo.git("checkout", "--quiet", "feature");
  await repo.git("merge", "--quiet", "--no-edit", "origin/main");
  return id;
}

describe("plain ari verify with decisions.signing required after a branch merged pushed upstream work", () => {
  test("passes upstream work signed by a key that upstream listed later, as --base does", async () => {
    await upstreamSignedByNewKey(await featureWork());

    const local = await verifyIn(repo, []);

    expect((await verifyIn(repo, ["--base", "origin/main"])).exitCode).toBe(0);
    expect(local.report.tasks).toEqual([]);
    expect(local.exitCode).toBe(0);
  });

  test("accepts the signers of every newest pushed commit when a pushed branch merged upstream work", async () => {
    const first = await featureWork();
    await repo.git("push", "--quiet", "origin", "feature");
    const id = await upstreamSignedByNewKey(first);
    const unchanged = await verifyIn(repo, []);
    rewriteRecord(repo.root, id, (record) => {
      record.notes.push({ at: NOTE_AT, promoted: false, text: "Noted on the branch" });
    });
    await repo.commitAll(`note ${id} on the branch`);

    const local = await verifyIn(repo, []);

    expect([unchanged.exitCode, unchanged.report.tasks]).toEqual([0, []]);
    expect(local.report.tasks.map((task) => [task.task, task.ok, task.problems])).toEqual([[id, true, []]]);
    expect(local.exitCode).toBe(0);
  });
});
