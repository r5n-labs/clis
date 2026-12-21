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

  test("says that the pre-push verify re-runs no command and that CI's Ariadne Verify re-runs them", () => {
    const hooks = section(rootGuide, "## Git Hooks and Custom Checks");
    for (const statement of [
      "Since #195 the pre-push `ari verify` re-runs no command",
      "CI's `Ariadne Verify` job re-runs the checks, invariants, regression and command gates of a pull request's tasks with `ari verify --base`",
    ]) {
      expect(hooks).toContain(statement);
    }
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

  test("describes the Ariadne Verify job in its CI section and says that it is not a required check yet", () => {
    const ci = section(githubGuide, "## CI");
    for (const statement of [
      "The `Ariadne Verify` job runs `ari verify --base`",
      "It runs only on pull requests: every change reaches `develop` and `main` through a pull request",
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
      "`Ariadne Verify` is not a required check yet",
      "adding the `Ariadne Verify` check to the required status checks of the rules that protect `develop` and `main`",
    ]) {
      expect(ci).toContain(statement);
    }
    expect(ci).not.toContain("does not print yet");
  });
});
