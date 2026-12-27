import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { ari, startedTask } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { basicContract } from "../helpers/run-queue";

const TRACKED = "outside/notes.md";
const WRITTEN = "written-by-git";
const REFUSED = "base must be a full commit hash or null";
const COMMANDS = [["check"], ["scope"], ["scope", "--staged"], ["done"]] as const;
const NOT_A_COMMIT = ["-R", "--no-index", "HEAD", "main", "a".repeat(39), "A".repeat(40), "a".repeat(41), ""];

const repo = perTestRepo(() => seededRepo({ [TRACKED]: "As committed.\n" }));

async function startedFrom(base: string): Promise<string> {
  const id = await startedTask(repo, basicContract("Write the parser"));
  const file = `.ari/tasks/${id}.json`;
  repo.write(file, `${JSON.stringify({ ...JSON.parse(repo.read(file)), base }, null, 2)}\n`);
  return id;
}

describe("the base of a task record", () => {
  test("never reaches git as an option that writes a file and hides a change from the scope", async () => {
    const written = join(repo.parent, WRITTEN);
    const id = await startedFrom(`--output=${written}`);
    const message = `Invalid task record "${id}": ${REFUSED}, got ${JSON.stringify(`--output=${written}`)}`;
    repo.write(TRACKED, "Changed outside the scope.\n");

    for (const command of COMMANDS) {
      const { exitCode, stdout } = await ari(repo, [...command, "--json"]);
      expect({ command, exitCode, written: existsSync(written) }).toEqual({ command, exitCode: 1, written: false });
      expect(JSON.parse(stdout)).toMatchObject({
        error: { hint: `Restore .ari/tasks/${id}.json from git; only ari writes it`, message },
      });
    }

    const verified = await ari(repo, ["verify", "--json"]);
    expect({ exitCode: verified.exitCode, written: existsSync(written) }).toEqual({ exitCode: 1, written: false });
    expect(JSON.parse(verified.stdout)).toMatchObject({
      failed: [id],
      tasks: [{ problems: [message], status: "invalid", task: id }],
    });
  });

  test.each(NOT_A_COMMIT)("is refused when it is %p", async (base) => {
    const id = await startedFrom(base);

    const { exitCode, stderr } = await ari(repo, ["check"]);

    expect(exitCode).toBe(1);
    expect(stderr).toContain(`Invalid task record "${id}": ${REFUSED}, got ${JSON.stringify(base)}`);
  });
});
