import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { ariJson } from "../helpers/cli";
import { createRepo, type TestRepo } from "../helpers/git-repo";
import { DESIGN, designText, type Restored, type Saved, snapshotIds, startSdlc, tree } from "../snapshots/helpers";
import { callTool } from "./helpers";

type Listing = { entries: { id: string; task: string; reason: string | null }[]; unreadable: unknown[] };
type View = { entry: { id: string; task: string; reason: string | null }; integrity: { ok: boolean } };
type Failure = { error: { _tag: string; message: string; hint?: string } };

let repo: TestRepo;

beforeEach(async () => {
  repo = await createRepo();
  repo.write("src/app.txt", "v1\n");
  await repo.commitAll("base");
});

afterEach(() => {
  repo.dispose();
});

describe("ari_snapshot", () => {
  test("saves the active task, says so when nothing changed, and keeps the CLI's documents", async () => {
    await startSdlc(repo);
    repo.write(DESIGN, designText("v1"));

    const saved = await callTool<Saved>(repo, "ari_snapshot", { reason: "design ready" });

    expect(saved).toMatchObject({
      data: { artifacts: [DESIGN], saved: true, stage: "design", status: "active", task: "design-it" },
      isError: false,
    });
    expect(snapshotIds(repo)).toEqual([saved.data.id]);
    const again = await callTool<Saved>(repo, "ari_snapshot", { reason: "design ready" });
    expect(again.data).toEqual({ ...saved.data, saved: false });
    expect(await ariJson<Saved>(repo, ["snapshot"])).toEqual(again.data);
    expect(snapshotIds(repo)).toEqual([saved.data.id]);
  });

  test("snapshots another task by id and records the reason", async () => {
    await startSdlc(repo);
    repo.write(DESIGN, designText("v1"));

    const saved = await callTool<Saved>(repo, "ari_snapshot", { reason: "by id", task: "design-it" });
    const shown = await callTool<View>(repo, "ari_snapshot_show", { id: saved.data.id });

    expect(shown.data).toMatchObject({ entry: { reason: "by id", task: "design-it" }, integrity: { ok: true } });
  });

  test("reports what the CLI reports when no task is active, and refuses an empty reason or an unknown argument", async () => {
    const idle = await callTool<Failure>(repo, "ari_snapshot");
    const cli = await ariJson<Failure>(repo, ["snapshot"]);
    expect(idle).toEqual({ data: cli, isError: true });

    const empty = await callTool<Failure>(repo, "ari_snapshot", { reason: "" });
    expect(empty.isError).toBe(true);
    expect(empty.data.error).toMatchObject({
      _tag: "UsageError",
      message: expect.stringContaining("arguments.reason"),
    });
    const unknown = await callTool<Failure>(repo, "ari_snapshot", { dryRun: true });
    expect(unknown.data.error.message).toContain('unknown key "dryRun"');
    expect(snapshotIds(repo)).toEqual([]);
  });

  test("cannot be asked to restore: the argument is refused and the changed design stays as it is", async () => {
    await startSdlc(repo);
    repo.write(DESIGN, designText("v1"));
    const saved = await callTool<Saved>(repo, "ari_snapshot");
    repo.write(DESIGN, designText("v2"));
    const before = tree(repo, ".ari", ".git/ari/snapshots");

    const refused = await callTool<Failure>(repo, "ari_snapshot", { restore: saved.data.id });

    expect(refused.isError).toBe(true);
    expect(refused.data.error.message).toContain('unknown key "restore"');
    expect(repo.read(DESIGN)).toBe(designText("v2"));
    expect(tree(repo, ".ari", ".git/ari/snapshots")).toEqual(before);
    const restored = await ariJson<Restored>(repo, ["snapshot", "restore", saved.data.id, "--dry-run"]);
    expect(restored.written.map((file) => file.path)).toEqual([DESIGN]);
  });
});

describe("ari_snapshot_list and ari_snapshot_show", () => {
  test("return the documents of the CLI and write nothing", async () => {
    await startSdlc(repo);
    repo.write(DESIGN, designText("v1"));
    const first = await callTool<Saved>(repo, "ari_snapshot", { reason: "first" });
    repo.write(DESIGN, designText("v2"));
    const second = await callTool<Saved>(repo, "ari_snapshot", { reason: "second" });
    const before = tree(repo, ".ari", ".git/ari");

    const listed = await callTool<Listing>(repo, "ari_snapshot_list");
    const own = await callTool<Listing>(repo, "ari_snapshot_list", { task: "design-it" });
    const other = await callTool<Listing>(repo, "ari_snapshot_list", { task: "someone-else" });
    const shown = await callTool<View>(repo, "ari_snapshot_show", { id: first.data.id });

    expect(listed.data.entries.map((entry) => entry.id)).toEqual([first.data.id, second.data.id]);
    expect(listed.data).toEqual(await ariJson<Listing>(repo, ["snapshot", "list"]));
    expect(own.data).toEqual(listed.data);
    expect(other.data.entries).toEqual([]);
    expect(shown.data).toEqual(await ariJson<View>(repo, ["snapshot", "show", first.data.id]));
    expect(tree(repo, ".ari", ".git/ari")).toEqual(before);
  });

  test("report an unknown snapshot and a bad id as the CLI does", async () => {
    const missing = await callTool<Failure>(repo, "ari_snapshot_show", { id: "20260101T000000000Z" });
    const traversal = await callTool<Failure>(repo, "ari_snapshot_show", { id: "../../../etc/passwd" });
    const absent = await callTool<Failure>(repo, "ari_snapshot_show", {});

    expect(missing).toEqual({
      data: await ariJson<Failure>(repo, ["snapshot", "show", "20260101T000000000Z"]),
      isError: true,
    });
    expect(traversal.data.error.message).toBe('The snapshot history has no entry "../../../etc/passwd"');
    expect(absent.data.error).toMatchObject({ _tag: "UsageError", message: expect.stringContaining("arguments.id") });
  });
});
