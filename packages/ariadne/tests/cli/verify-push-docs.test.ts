import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { NOT_RERUN } from "../helpers/verify-push";

const PACKAGE = join(import.meta.dir, "..", "..");
const DESIGN = readFileSync(join(PACKAGE, "docs", "design.md"), "utf8");
const REFERENCE = readFileSync(join(PACKAGE, "docs", "reference.md"), "utf8");
const README = readFileSync(join(PACKAGE, "README.md"), "utf8");
const AGENTS = readFileSync(join(PACKAGE, "AGENTS.md"), "utf8");
const SECURITY = readFileSync(join(PACKAGE, "..", "..", "SECURITY.md"), "utf8");
const DOCUMENTS: [string, string][] = [
  ["docs/design.md", DESIGN],
  ["docs/reference.md", REFERENCE],
  ["README.md", README],
  ["AGENTS.md", AGENTS],
  ["SECURITY.md", SECURITY],
];
const RERUN_CLAIMS = [
  "(the pre-push hook included)",
  "the pre-push hook re-runs",
  "the hook re-runs",
  "plain `ari verify` re-runs",
  "Plain `ari verify` re-runs",
  "the pre-push hook makes a base worktree",
];
const RETIRED_WORDING = [
  "`ari verify --base <upstream>`",
  "exactly as before (the selection",
  "decides everything that needs none exactly as before",
  "stays exactly as before",
  "the hook went from",
  "a few git calls per selected task",
  "as The range says",
];
const COMMAND_FREE_FINDINGS =
  "(the selection, the records and contracts against git, the frozen values, continuity, evidence integrity, scope, locks, coverage, deleted and reopened done tasks, configuration changes, signatures and the design gate's check for local copies)";
const PASSES_THE_HOOK =
  "a task whose only failures would be command outcomes passes the hook and fails CI's `ari verify --base <ref>`";
const HOOK_ROW = "`pre-push` runs `ari verify`, which re-runs no command";
const PUSH_TIME = "puts `ari verify --base <ref>` in its pre-push hook";
const FIXED_REF =
  "with a fixed `<ref>` that every branch has, such as `origin/main`: `@{upstream}` names no commit on the first push of a branch without an upstream";

function occurrences(text: string, phrase: string): number {
  return text.split(phrase).length - 1;
}

describe("the documentation of a pre-push ari verify that starts no command", () => {
  test.each(DOCUMENTS)("%s claims nowhere that the pre-push hook re-runs a command", (_path, text) => {
    for (const claim of RERUN_CLAIMS) expect(text, claim).not.toContain(claim);
  });

  test.each(DOCUMENTS)(
    "%s describes local mode in the present and names a fixed reference for the hook",
    (_path, text) => {
      for (const wording of RETIRED_WORDING) expect(text, wording).not.toContain(wording);
    },
  );

  test("the design describes local mode once, under What runs, and points to it from the range", () => {
    expect(DESIGN).toContain(
      "Without remote-tracking refs it selects nothing more. It starts no command (see What runs).",
    );
    expect(DESIGN).toContain(
      "**What runs.** Plain `ari verify`, the pre-push hook, starts no command: no contract check or invariant, no command gate and no regression gate, so no base worktree, no `regression.setup` and no checkout hash.",
    );
    expect(occurrences(DESIGN, COMMAND_FREE_FINDINGS)).toBe(1);
    expect(occurrences(DESIGN, PASSES_THE_HOOK)).toBe(1);
    expect(DESIGN).toContain(`\`${NOT_RERUN}\`, once per gate kind and stage`);
    expect(DESIGN).toContain(`${PUSH_TIME}, ${FIXED_REF}`);
    expect(DESIGN).toContain(
      "Under `--base` and `--all`, verify re-runs the commands of the authoritative contract: the working tree's",
    );
    expect(DESIGN).toContain("plain `ari verify` stops after the first phase");
    expect(DESIGN).toContain("**One checkout, guarded.** Under `--base` and `--all` the commands still run");
    expect(DESIGN).toContain("Under `--base` and `--all`, a `regression` gate runs `evaluateRegression`");
    expect(DESIGN).toContain("Under `--base` and `--all`, a `command` gate of a project pack runs again");
    expect(DESIGN).toContain(
      `- in plain \`ari verify\`, the pre-push hook, the outcome of every checks, invariants, regression and command gate that \`--base\` would re-run, once per gate kind and stage (\`${NOT_RERUN}\`), because the hook starts no command (see What runs).`,
    );
    expect(DESIGN).toContain(
      "Plain `ari verify`, the pre-push hook, starts no command, makes no base worktree and hashes no checkout, so it costs its git calls alone: 83 for a branch",
    );
    expect(DESIGN).toContain(HOOK_ROW);
  });

  test("the reference describes local mode once, under What runs, and points to it from the ari verify row", () => {
    expect(REFERENCE).toContain(
      "Without either it is the pre-push hook: the active task, uncommitted changes to done tasks and the commits that no remote-tracking ref holds, and it re-runs no command (see What runs).",
    );
    expect(REFERENCE).toContain("**What runs.** Plain `ari verify`, the pre-push hook, runs no command");
    expect(occurrences(REFERENCE, COMMAND_FREE_FINDINGS)).toBe(1);
    expect(occurrences(REFERENCE, PASSES_THE_HOOK)).toBe(1);
    expect(REFERENCE).toContain(`${PUSH_TIME}, ${FIXED_REF}`);
    expect(REFERENCE).toContain("Plain `ari verify` recomputes only the gates that need no command");
    expect(REFERENCE).toContain("in plain `ari verify`, the gates that it did not re-run after them");
    expect(REFERENCE).toContain("In plain `ari verify` the outcome of every command stays on trust as well");
    expect(REFERENCE).toContain(HOOK_ROW);
    expect(occurrences(REFERENCE, NOT_RERUN)).toBeGreaterThanOrEqual(4);
  });

  test("the README says that the hook re-runs nothing and that CI must run ari verify --base", () => {
    expect(README).toContain(HOOK_ROW);
    expect(README).toContain(
      "it re-runs the contract's checks and invariants, recomputes designs, criteria and regression gates",
    );
    expect(README).toContain("**Upgrading from ari 0.11 or earlier:** the pre-push hook no longer re-runs commands.");
    expect(README).toContain(`(\`${NOT_RERUN}\`)`);
    expect(README).toContain("so run `ari verify --base <ref>` in CI, which re-runs them");
    expect(README).toContain(`${PUSH_TIME} instead of \`ari verify\`, ${FIXED_REF}`);
  });

  test("the security policy says that only CI's ari verify --base re-runs the commands", () => {
    expect(SECURITY).toContain(
      "The pre-push hook, plain `ari verify`, re-runs no command: it checks records, contracts, scope, locks, coverage and signatures, and lists the checks, invariants, regression and command gates as attested, so only `ari verify --base <ref>` in CI re-runs them.",
    );
    expect(SECURITY).toContain(
      "Under `--base` and `--all`, verify reads every record, contract, pack and locked file that it judges",
    );
  });

  test("the package guide names the modules that leave the commands out in local mode", () => {
    for (const name of ["withoutCommands", "startsCommand", "notRerun", "NOT_RERUN", "isTrusted", "runConfigSpecs"]) {
      expect(AGENTS, name).toContain(name);
    }
    expect(AGENTS).toContain("services/verify/");
    expect(AGENTS).toContain("Local mode (plain `ari verify`, the pre-push hook) starts no command");
  });
});
