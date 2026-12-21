import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { readRecord } from "../../src/services/store";
import { cliEnv, startedTask, TERMINAL_ENTRY } from "../helpers/cli";
import { createRepo, perTestRepo } from "../helpers/git-repo";
import type { ContractFields } from "../helpers/tasks";

const PACKAGE_ROOT = resolve(import.meta.dir, "../..");
const PROMPTS_PATH = Bun.resolveSync("@clack/prompts", PACKAGE_ROOT);
const JUDGED_FILE = "src/f.txt";
const GATED_PACK = [
  "name: gated",
  "description: A command gate judges the change",
  "stages:",
  "  - name: implement",
  "    instruction: Implement it.",
  "    gates:",
  `      - { kind: command, run: grep -q good ${JUDGED_FILE} }`,
  "      - { kind: scope }",
  "",
].join("\n");
const FIELDS: ContractFields = {
  checks: { good: { run: `grep -q good ${JUDGED_FILE}` } },
  criteria: [{ checks: ["good"], id: "AC-1", text: "The judged file is good" }],
  pack: "gated",
  scope: ["src/**"],
  title: "Make the file good",
};
const UNTRUSTED = { ARI_TRUST_CONFIG: "0" };

const repo = perTestRepo(() => createRepo());

function doneWhileTrustIsAsked(asked: string): string {
  return `
    import { appendFileSync, writeFileSync } from "node:fs";
    import { mock } from "bun:test";
    const original = { ...(await import(${JSON.stringify(PROMPTS_PATH)})) };
    mock.module(${JSON.stringify(PROMPTS_PATH)}, () => ({
      ...original,
      confirm: async (params) => {
        appendFileSync(${JSON.stringify(asked)}, params.message + "\\n");
        writeFileSync(${JSON.stringify(join(repo.root, JUDGED_FILE))}, "good\\n");
        return true;
      },
    }));
    process.argv = [process.execPath, "ari", "done"];
    await import(${JSON.stringify(TERMINAL_ENTRY)});
  `;
}

describe("the trust question of ari done", () => {
  test("is asked before the tree is hashed, so a file saved while it is open is judged by every gate", async () => {
    repo.write(JUDGED_FILE, "bad\n");
    repo.write(".ari/packs/gated.yaml", GATED_PACK);
    await repo.commitAll("gated pack");
    const id = await startedTask(repo, FIELDS);
    const asked = join(repo.parent, "asked.txt");

    const done = Bun.spawnSync([process.execPath, "--eval", doneWhileTrustIsAsked(asked)], {
      cwd: repo.root,
      env: { ...cliEnv(repo), ...UNTRUSTED },
    });

    const output = { exitCode: done.exitCode, stderr: done.stderr.toString() };
    expect(output.stderr).not.toContain("the working tree changed while the gates ran");
    expect(output).toMatchObject({ exitCode: 0 });
    expect(existsSync(asked)).toBe(true);
    expect(readFileSync(asked, "utf8").trim().split("\n")).toHaveLength(1);
    expect(readRecord(repo.root, id)).toMatchObject({ attempts: 0, status: "done" });
  });
});
