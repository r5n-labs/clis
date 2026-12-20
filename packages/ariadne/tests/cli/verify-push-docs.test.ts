import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { NOT_RERUN } from "../helpers/verify-push";

const PACKAGE = join(import.meta.dir, "..", "..");
const DESIGN = readFileSync(join(PACKAGE, "docs", "design.md"), "utf8");
const REFERENCE = readFileSync(join(PACKAGE, "docs", "reference.md"), "utf8");
const README = readFileSync(join(PACKAGE, "README.md"), "utf8");
const AGENTS = readFileSync(join(PACKAGE, "AGENTS.md"), "utf8");
const DOCUMENTS: [string, string][] = [
  ["docs/design.md", DESIGN],
  ["docs/reference.md", REFERENCE],
  ["README.md", README],
  ["AGENTS.md", AGENTS],
];
const RERUN_CLAIMS = [
  "(the pre-push hook included)",
  "the pre-push hook re-runs",
  "the hook re-runs",
  "plain `ari verify` re-runs",
  "Plain `ari verify` re-runs",
  "the pre-push hook makes a base worktree",
];
const COMMAND_FREE_FINDINGS =
  "(the selection, the records and contracts against git, the frozen values, continuity, evidence integrity, scope, locks, coverage, deleted and reopened done tasks, configuration changes, signatures and the design gate's check for local copies)";
const HOOK_ROW = "`pre-push` runs `ari verify`, which re-runs no command";
const PUSH_TIME = "puts `ari verify --base <upstream>` in its pre-push hook";

describe("the documentation of a pre-push ari verify that starts no command", () => {
  test.each(DOCUMENTS)("%s claims nowhere that the pre-push hook re-runs a command", (_path, text) => {
    for (const claim of RERUN_CLAIMS) expect(text, claim).not.toContain(claim);
  });

  test("the design says that plain ari verify starts no command and what it still decides", () => {
    expect(DESIGN).toContain(
      "It starts no command: no contract check or invariant, no command gate and no regression gate, so no base worktree, no `regression.setup` and no checkout hash.",
    );
    expect(DESIGN).toContain(COMMAND_FREE_FINDINGS);
    expect(DESIGN).toContain(`\`${NOT_RERUN}\`, once per gate kind and stage`);
    expect(DESIGN).toContain(
      "a task whose only failures would be command outcomes passes the hook and fails CI's `ari verify --base <ref>`",
    );
    expect(DESIGN).toContain(PUSH_TIME);
    expect(DESIGN).toContain("**What runs.** Under `--base` and `--all`, verify re-runs the commands");
    expect(DESIGN).toContain("plain `ari verify` stops after the first phase");
    expect(DESIGN).toContain("**One checkout, guarded.** Under `--base` and `--all` the commands still run");
    expect(DESIGN).toContain(
      "- in plain `ari verify`, the pre-push hook, the outcome of every checks, invariants, regression and command gate that `--base` would re-run",
    );
    expect(DESIGN).toContain(
      "Plain `ari verify`, the pre-push hook, starts no command, makes no base worktree and hashes no checkout",
    );
    expect(DESIGN).toContain(HOOK_ROW);
  });

  test("the reference describes local mode in the ari verify row and in What verify trusts", () => {
    expect(REFERENCE).toContain(
      "Without either it is the pre-push hook: the active task, uncommitted changes to done tasks and the commits that no remote-tracking ref holds, and it re-runs no command",
    );
    expect(REFERENCE).toContain(`as attested, \`${NOT_RERUN}\``);
    expect(REFERENCE).toContain("**What runs.** Plain `ari verify`, the pre-push hook, runs no command");
    expect(REFERENCE).toContain(COMMAND_FREE_FINDINGS);
    expect(REFERENCE).toContain(PUSH_TIME);
    expect(REFERENCE).toContain("Plain `ari verify` recomputes only the gates that need no command");
    expect(REFERENCE).toContain("in plain `ari verify`, the gates that it did not re-run after them");
    expect(REFERENCE).toContain("In plain `ari verify` the outcome of every command stays on trust as well");
    expect(REFERENCE).toContain(HOOK_ROW);
    expect(REFERENCE.split(NOT_RERUN).length - 1).toBeGreaterThanOrEqual(4);
  });

  test("the README says that the hook re-runs nothing and that CI must run ari verify --base", () => {
    expect(README).toContain(HOOK_ROW);
    expect(README).toContain("**Upgrading from ari 0.11 or earlier:** the pre-push hook no longer re-runs commands.");
    expect(README).toContain(`(\`${NOT_RERUN}\`)`);
    expect(README).toContain("so run `ari verify --base <ref>` in CI, which re-runs them");
    expect(README).toContain(PUSH_TIME);
  });

  test("the package guide names the modules that leave the commands out in local mode", () => {
    for (const name of ["withoutCommands", "startsCommand", "notRerun", "NOT_RERUN", "isTrusted", "runConfigSpecs"]) {
      expect(AGENTS, name).toContain(name);
    }
    expect(AGENTS).toContain("services/verify/");
    expect(AGENTS).toContain("Local mode (plain `ari verify`, the pre-push hook) starts no command");
  });
});
