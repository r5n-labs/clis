import { afterEach, beforeEach, expect, test } from "bun:test";
import type { TaskRecord } from "../../src/domain/types";
import { ari, ariJson, expectOk } from "../helpers/cli";
import { createRepo, type TestRepo } from "../helpers/git-repo";
import { contractText } from "../helpers/tasks";

const PACK = ".ari/packs/strict.yaml";
const CONFIG = ".ari/config.json";

let repo: TestRepo;

beforeEach(async () => {
  repo = await createRepo();
  repo.write("src/app.txt", "v1\n");
  writePack(["{ kind: checks, select: all, expect: pass }", "{ kind: review }", "{ kind: scope }"]);
  await repo.commitAll("base");
});

afterEach(() => {
  repo.dispose();
});

function writePack(gates: string[]): void {
  const lines = gates.map((gate) => `      - ${gate}`).join("\n");
  repo.write(PACK, `name: strict\nstages:\n  - name: fix\n    instruction: Fix it.\n    gates:\n${lines}\n`);
}

function writeConfig(change: Record<string, unknown>): void {
  repo.write(CONFIG, JSON.stringify({ ...JSON.parse(repo.read(CONFIG)), ...change }));
}

async function startedTask(check: string, review: string): Promise<string> {
  writeConfig({ review: { command: review } });
  const created = await ariJson<{ id: string; contractPath: string }>(repo, ["new", "Keep the gates"]);
  const criteria = [{ checks: ["works"], id: "AC-1", text: "The change works" }];
  repo.write(
    created.contractPath,
    contractText({
      checks: { works: { run: check } },
      criteria,
      pack: "strict",
      scope: ["src/**"],
      title: "Keep the gates",
    }),
  );
  await repo.commitAll("contract");
  await expectOk(repo, ["ready", created.id]);
  await expectOk(repo, ["start", created.id]);
  return created.id;
}

test.each<[string, { check: string; review: string }, () => void]>([
  [
    "its pack drops the gate that would fail",
    { check: "false", review: "true" },
    () => writePack(["{ kind: review }", "{ kind: scope }"]),
  ],
  [
    "its review command is swapped for one that passes",
    { check: "true", review: "false" },
    () => writeConfig({ review: { command: "true" } }),
  ],
  [
    "the test globs stop matching its tests",
    { check: "true", review: "true" },
    () => writeConfig({ testGlobs: ["none/**"] }),
  ],
])("ari done refuses a task after %s until 'ari amend' records it", async (_name, { check, review }, weaken) => {
  const id = await startedTask(check, review);
  weaken();

  const refused = await ari(repo, ["done"]);
  const status = (JSON.parse(repo.read(`.ari/tasks/${id}.json`)) as TaskRecord).status;
  const checked = await ariJson<{ gatesChanged: boolean }>(repo, ["check"]);
  await expectOk(repo, ["amend", id, "--reason", "Gate settings changed on purpose"]);
  const accepted = JSON.parse(repo.read(`.ari/tasks/${id}.json`)) as TaskRecord;

  expect(refused.exitCode).toBe(1);
  expect(refused.stderr).toContain(`The gates of "${id}" changed after they were frozen`);
  expect(status).toBe("active");
  expect(checked.gatesChanged).toBe(true);
  expect(accepted.history.at(-1)).toMatchObject({ type: "amended" });
});
