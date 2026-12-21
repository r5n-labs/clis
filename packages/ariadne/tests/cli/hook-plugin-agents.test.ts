import { describe, expect, test } from "bun:test";
import { ari } from "../helpers/cli";
import { createRepo, perTestRepo } from "../helpers/git-repo";

const FAILURE_EXIT_CODE = 1;
const CI_MODE = "'ari verify --base <ref>' in CI";
const PLAIN_VERIFY_IN_CI = "'ari verify' in CI";

describe("ari hook for an agent whose hooks are in-process plugins", () => {
  const repo = perTestRepo(() => createRepo({ initialise: false }));

  test.each(["amp", "opencode"])("ari hook %s names ari verify --base for CI", async (agent) => {
    const result = await ari(repo, ["hook", agent, "session-start"], { stdin: "{}" });

    expect(result.exitCode).toBe(FAILURE_EXIT_CODE);
    expect(result.stderr).toContain("hooks run only as in-process plugins, which ari does not ship");
    expect(result.stderr).toContain(CI_MODE);
    expect(result.stderr).not.toContain(PLAIN_VERIFY_IN_CI);
  });
});
