import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const REPOSITORY_ROOT = join(import.meta.dir, "../..");
const MAX_GUIDE_LINES = 150;
const FILE_SIZE_CELL = "`bun run lint:size`";
const ARI_BLOCK_START = "<!-- ari:begin -->";
const LIVE_PLAN = { command: "bun argus run --dry-run --base <rev>", marker: /\bargus run --dry-run\b/ };
const RETIRED_PLAN = { command: "bun argus check --base <rev>", marker: /\bargus check\b/ };

const read = (path: string) => readFileSync(join(REPOSITORY_ROOT, path), "utf8");
const rootGuide = read("AGENTS.md");
const toolsGuide = read("tools/AGENTS.md");
const githubGuide = read(".github/AGENTS.md");

function section(markdown: string, heading: string): string | null {
  const lines = markdown.split("\n");
  const start = lines.indexOf(heading);
  if (start < 0) return null;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith("## ") || line === ARI_BLOCK_START);
  return rest.slice(0, end < 0 ? undefined : end).join("\n");
}

function tableCells(markdown: string | null): string[] {
  return (markdown ?? "")
    .split("\n")
    .filter((line) => line.startsWith("|"))
    .flatMap((line) => line.split("|").map((cell) => cell.trim()));
}

describe("the root AGENTS.md", () => {
  test("stays under its line limit", () => {
    expect(rootGuide.split("\n").length - 1).toBeLessThan(MAX_GUIDE_LINES);
  });

  test("lists the file-size check and the live argus plan command in its Quick Reference", () => {
    const cells = tableCells(section(rootGuide, "## Quick Reference"));
    expect(cells).toContain(FILE_SIZE_CELL);
    expect(cells).toContain(`\`${LIVE_PLAN.command}\``);
  });

  test("introduces the custom checks in the git hooks section, before the ari block", () => {
    expect(rootGuide.split("\n")).not.toContain("## Git Hooks");
    const custom = section(rootGuide, "## Git Hooks and Custom Checks");
    expect(custom).not.toBeNull();
    for (const name of [".argus/config.json", "lint:size", "tools/AGENTS.md"]) expect(custom).toContain(name);
  });

  test("says that the pre-push verify re-runs no command and that CI's required Ariadne Verify re-runs them", () => {
    const hooks = section(rootGuide, "## Git Hooks and Custom Checks");
    for (const statement of [
      "Since #195 the pre-push `ari verify` re-runs no command",
      "CI's `Ariadne Verify` job re-runs the checks, invariants, regression and command gates of a pull request's tasks with `ari verify --base`",
      "with `ari verify --base`, and it is a required check on `develop`",
    ]) {
      expect(hooks).toContain(statement);
    }
  });
});

describe("the test timeout in the guides", () => {
  test("the root guide lets an explicit --timeout win and limits the first-file remark to runs without --parallel", () => {
    const testing = section(rootGuide, "## Testing");
    expect(testing).toContain("An explicit `--timeout` wins over `test-setup.ts`'s 30 s default");
    expect(testing).toContain(
      "to a multi-file `bun test` without `--parallel`: there Bun applies that default to the first file only",
    );
    expect(testing).not.toContain("to any multi-file `bun test`");
  });

  test("the tools guide names the lookup, its fallback, the 5000 ms exception and the test to run when Bun moves", () => {
    const bullet = toolsGuide.split("\n").find((line) => line.startsWith("- `scripts/test-timeout.test.ts`"));
    for (const statement of [
      "`/proc/self/cmdline`, or `_NSGetArgv` through `bun:ffi` on macOS",
      "a macOS sandbox, which refuses to start the setuid `ps`, does not hide the flag",
      "If the lookup fails, the run keeps 30 s whatever `--timeout` says and prints a warning with the reason",
      "an explicit `--timeout 5000` counts as no flag",
      "Run this test when you move Bun",
    ]) {
      expect(bullet).toContain(statement);
    }
    expect(bullet).not.toContain("/bin/ps");
  });
});

describe("the tools AGENTS.md", () => {
  test("lists the file-size check in its Commands table", () => {
    expect(tableCells(section(toolsGuide, "## Commands"))).toContain(FILE_SIZE_CELL);
  });

  test("explains the committed argus config in a Custom Checks section", () => {
    expect(section(toolsGuide, "## Custom Checks")).toContain(".argus/config.json");
  });
});

describe("the argus plan command in the guides", () => {
  test.each([
    ["AGENTS.md", rootGuide],
    ["tools/AGENTS.md", toolsGuide],
  ])("%s names only the plan command that argus offers", (_path, guide) => {
    expect(guide).not.toMatch(RETIRED_PLAN.marker);
  });

  test.each([
    ["AGENTS.md", rootGuide],
    ["tools/AGENTS.md", toolsGuide],
  ])("%s passes once only its plan command is swapped for the other form", (_path, guide) => {
    expect(guide.replaceAll(LIVE_PLAN.command, RETIRED_PLAN.command)).not.toMatch(LIVE_PLAN.marker);
  });
});

describe("the CI and release AGENTS.md", () => {
  test("names argus state among the ignored files that block a release pack", () => {
    const bullets = githubGuide
      .split("\n")
      .filter((line) => line.startsWith("- ") && line.includes("roll --npm") && line.includes("package:dryRun"));
    expect(bullets).not.toEqual([]);
    for (const bullet of bullets) expect(bullet).toContain("`.argus/`");
  });

  test("describes the Ariadne Verify job in its CI section and says that it is a required check on develop", () => {
    const ci = section(githubGuide, "## CI");
    for (const statement of [
      "The `Ariadne Verify` job runs `ari verify --base`",
      "It runs on pull requests and on dispatched runs (`workflow_dispatch`), never on pushes: every change reaches `develop` through a pull request (the repository has no `main` branch)",
      "on a dispatched run the default branch's tip, read anonymously with `git ls-remote`",
      "takes no base from whoever dispatched it",
      "the release commit, which carries no task",
      "is both the `--base` and the source of the verifier",
      "extracts its tree under `runner.temp`, outside the checkout",
      "with `--no-env-file` and `--config=/dev/null`",
      "For a pull request stacked on another feature branch, the base is that branch's tip",
      "It sets `ARI_TRUST_CONFIG=1` on the verify step only",
      "that adds no exposure, because the job already runs the pull request's own `bun install` and contract checks",
      "to see why a check failed, run its command",
      "names each command on stderr as it starts",
      "the redacted last 60 lines of each failing command's output",
      "`Ariadne Verify` is a required check on `develop`",
      "the `develop only through checked pull requests` ruleset",
      "CI runs on pushes to `main` and `develop`",
      "so a dispatched run on `develop` never cancels that branch's push run",
    ]) {
      expect(ci).toContain(statement);
    }
    expect(ci).not.toContain("not a required check");
    expect(ci).not.toContain("protect `develop` and `main`");
    expect(ci).not.toContain("does not print yet");
    expect(ci).not.toContain("It runs only on pull requests");
  });

  test("lets a contract check the build, which measures each CLI from a fresh process on Linux", () => {
    const ci = section(githubGuide, "## CI");
    expect(ci).toContain("a contract may check `bun run build`");
    expect(ci).not.toContain("no contract may check");
    expect(ci).not.toContain("counts the build process on Linux");
  });

  test("says that latest names the placeholder until the first release, and how an interrupted reservation is repaired", () => {
    const releases = section(githubGuide, "## Releases");
    for (const statement of [
      "The registry points `latest` at the first version of a new name whatever `--tag` says",
      "`latest` names the `0.0.0` placeholder until the first release moves it",
      "installing the name before then warns only once the placeholder is deprecated",
      "Ctrl-C ends npm, not the script",
      "Running the script again for a name whose placeholder is published but not deprecated publishes nothing, deprecates it",
      "only when its stdin and stdout are terminals",
    ]) {
      expect(releases).toContain(statement);
    }
    expect(toolsGuide).toContain("For a name whose `0.0.0` is the placeholder without a deprecation");
    for (const guide of [githubGuide, toolsGuide]) {
      expect(guide).not.toContain("stays free");
      expect(guide).not.toContain("names the deprecated `0.0.0`");
    }
  });

  test("says that the release keeps its unit binaries as long as the run can wait or be re-run, and why", () => {
    const releases = section(githubGuide, "## Releases");
    expect(releases).toContain("their artifacts are kept for 30 days, like `sisyphus-release-state`");
    expect(releases).toContain(
      "GitHub lets a job wait that long for its approval and a run be re-run that long after its first attempt",
    );
  });

  test("says that a release commit cancels the Release PR run but never a running Release run", () => {
    const ci = section(githubGuide, "## CI");
    for (const statement of [
      "a newer push to `develop`, a release commit included, cancels the `Release PR` run that is still preparing the release PR",
      "A running `Release` run is never cancelled: `roll --pr` carries forward only a release that can no longer be published",
    ]) {
      expect(ci).toContain(statement);
    }
  });

  test("describes the release PR on release commits, the Release source check and the carry of an unpublishable release", () => {
    const releases = section(githubGuide, "## Releases");
    for (const statement of [
      "release commits included",
      "`ReleaseSourceChanged`",
      "`Release source`",
      "`planned` or `blocked`",
      "gh workflow run release-pr.yml --ref develop",
      "Prepared from",
      "the release PR's pushes start no workflow",
      "except `workflow_dispatch` and `repository_dispatch`",
      'runs `gh workflow run ci.yml --repo "$GITHUB_REPOSITORY" --ref "$RELEASE_BRANCH"`',
      "which needs `actions: write`",
      "Only `dispatch-ci` holds `actions: write`, and it runs no checkout or install",
      "its concurrency group is `ci-workflow_dispatch-refs/heads/sisyphus/release`",
      "a dispatch never cancels a push run",
      "before `dispatch-ci` ran leaves the release PR's head commit without checks",
      "attach to the release PR's head commit",
      "never with an admin bypass",
    ]) {
      expect(releases).toContain(statement);
    }
    for (const retired of ["skips pushes whose head commit starts with", "the workflow opens a fresh PR"]) {
      expect(releases).not.toContain(retired);
    }
  });
});
