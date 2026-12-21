import { describe, expect, test } from "bun:test";
import { FAILURE_THEN_LATE_THROW, jsonDocument, runScript } from "./helpers/demo";

const OWN_EXIT_CODE = 5;
const LATE_EXIT_CODE = 7;
const LATE_FAILURE = "late failure";
const CANCEL_DOCUMENT = jsonDocument({
  error: { _tag: "Cancel", message: "Operation cancelled", exitCode: 0, causes: [] },
});
const EXIT_ZERO_DOCUMENT = jsonDocument({
  error: { _tag: "Exit", message: "own failure", hint: "fix it", exitCode: 0, causes: [] },
});
const EXIT_FIVE_DOCUMENT = jsonDocument({
  error: { _tag: "Exit", message: "own failure", hint: "fix it", exitCode: OWN_EXIT_CODE, causes: [] },
});
const RESULT_DOCUMENT = jsonDocument({ finished: true });

const run = (argv: readonly string[]) => runScript(FAILURE_THEN_LATE_THROW, ["fail", ...argv]);

describe("the exit code of a failure that was rendered", () => {
  test.each([
    { how: "cancel", document: CANCEL_DOCUMENT },
    { how: "exit-zero", document: EXIT_ZERO_DOCUMENT },
  ])("is 0 for $how even when a timer throws later: --json", ({ how, document }) => {
    const result = run(["--how", how, "--json"]);

    expect(result).toMatchObject({ exitCode: 0, stdout: document });
    expect(result.stderr).not.toContain(LATE_FAILURE);
  });

  test.each(["cancel", "exit-zero"])("is 0 for %s even when a timer throws later", (how) => {
    const result = run(["--how", how]);

    expect(result).toMatchObject({ exitCode: 0, stdout: "" });
    expect(result.stderr).not.toContain(LATE_FAILURE);
  });

  test("ends a Cancel while a timer keeps the event loop alive", () => {
    expect(run(["--how", "cancel", "--hold", "--json"])).toMatchObject({ exitCode: 0, stdout: CANCEL_DOCUMENT });
  });

  test("stays the code of the failure for an Exit with a non-zero code", () => {
    const result = run(["--how", "exit-five", "--json"]);

    expect(result).toMatchObject({ exitCode: OWN_EXIT_CODE, stdout: EXIT_FIVE_DOCUMENT });
    expect(result.stderr).not.toContain(LATE_FAILURE);
  });

  test("is set by a later failure when the command only wrote its result", () => {
    const result = run(["--how", "result", "--json"]);

    expect(result).toMatchObject({ exitCode: LATE_EXIT_CODE, stdout: RESULT_DOCUMENT });
    expect(result.stderr).toContain(LATE_FAILURE);
  });
});
