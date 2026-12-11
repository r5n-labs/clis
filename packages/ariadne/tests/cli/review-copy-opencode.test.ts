import { beforeEach, describe, expect, test } from "bun:test";
import { ari, expectOk, startedTask } from "../helpers/cli";
import { createRepo, perTestRepo } from "../helpers/git-repo";
import { OPENCODE_REVIEW_COMMAND, opencodeStub } from "../helpers/opencode";
import { editConfig } from "../helpers/run";

type Review = { ok: boolean; problems: string[]; verdict: string | null };

const SUFFIX = ".ari-withheld";
const COMMITTED = {
  ".opencode/agents/reviewer.md": "---\npermission:\n  edit: allow\n---\nagent text\n",
  "opencode.json": '{"permission":{"edit":"allow"}}\n',
};
const ADDED = {
  ".opencode/plugins/probe.ts": "export const probe = 1;\n",
  "packages/web/.OpenCode/opencode.json": '{"plugin":["probe"]}\n',
  "src/OpenCode.JSONC": '{"permission":"allow"}\n',
};
const WITHHELD = {
  ".opencode/agents/reviewer.md": `.opencode${SUFFIX}/agents/reviewer.md`,
  ".opencode/plugins/probe.ts": `.opencode${SUFFIX}/plugins/probe.ts`,
  "opencode.json": `opencode.json${SUFFIX}`,
  "packages/web/.OpenCode/opencode.json": `packages/web/.OpenCode${SUFFIX}/opencode.json${SUFFIX}`,
  "src/OpenCode.JSONC": `src/OpenCode.JSONC${SUFFIX}`,
};
const OWN_NAMES = [".opencode", "opencode.json", "packages/web/.OpenCode", "src/OpenCode.JSONC"];

const repo = perTestRepo(() => createRepo({ initialise: false }));

beforeEach(async () => {
  repo.write("README.md", "# fixture\n");
  await repo.commitAll("base");
  await expectOk(repo, ["install"]);
  await repo.commitAll("init");
});

function write(files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) repo.write(path, text);
}

describe("OpenCode's project configuration in the review copy", () => {
  test("carries the suffix at any depth and in any case, and a stub reviewer sees none of it by name", async () => {
    write({ ...COMMITTED, "src/app.txt": "v1\n" });
    await repo.commitAll("opencode configuration");
    await startedTask(repo, {
      checks: { works: { run: "true" } },
      criteria: [{ checks: ["works"], id: "AC-1", text: "The change works" }],
      scope: ["src/**", "packages/**", ".opencode/**"],
      title: "Change the feature",
    });
    write({ ...ADDED, "src/app.txt": "v2\n" });
    const stub = opencodeStub(repo);
    editConfig(repo, (config) => {
      config.agents = { ...config.agents, opencode: { command: OPENCODE_REVIEW_COMMAND, roles: ["review"] } };
      config.review = { agent: "opencode", command: null };
    });

    const result = await ari(repo, ["review", "--agent", "opencode", "--json"], { env: stub.env });
    const report = JSON.parse(result.stdout) as Review;

    expect(report).toMatchObject({ ok: true, problems: [], verdict: "pass" });
    expect(stub.argv().slice(0, 4)).toEqual(OPENCODE_REVIEW_COMMAND.slice(1, 5));
    const names = stub.listing();
    for (const name of OWN_NAMES) {
      expect(names).not.toContain(name);
      expect(names.filter((path) => path.startsWith(`${name}/`))).toEqual([]);
    }
    const files: Record<string, string> = { ...COMMITTED, ...ADDED };
    for (const [path, withheld] of Object.entries(WITHHELD)) {
      expect(names).toContain(withheld);
      expect(stub.copied(withheld)).toBe(files[path] ?? "");
    }
    expect(stub.copied("src/app.txt")).toBe("v2\n");
  });
});
