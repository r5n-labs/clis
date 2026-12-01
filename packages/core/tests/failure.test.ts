import { describe, expect, test } from "bun:test";
import { jsonDocument, runScript, STARTUP_FAILURE } from "./helpers/demo";

const STARTUP_EXIT_CODE = 4;
const USAGE_EXIT_CODE = 2;
const PAYLOAD = "{ code: 'rate_limited', retry: { after: 5 } }";

const EXIT_DOCUMENT = {
  _tag: "Exit",
  message: "Home not found",
  hint: "Pass --home <path>",
  exitCode: STARTUP_EXIT_CODE,
  causes: ["ENOENT"],
};

describe("renderFailure before the CLI starts", () => {
  test.each([
    {
      kind: "exit",
      exitCode: STARTUP_EXIT_CODE,
      error: EXIT_DOCUMENT,
      lines: ["Home not found", "Pass --home <path>", "caused by: ENOENT"],
    },
    {
      kind: "usage",
      exitCode: USAGE_EXIT_CODE,
      error: {
        _tag: "Conflict",
        message: "Choose one source",
        hint: "Pass --file or --stdin",
        exitCode: USAGE_EXIT_CODE,
        causes: ["both given"],
      },
      lines: ["Choose one source", "Pass --file or --stdin", "caused by: both given"],
    },
    {
      kind: "error",
      exitCode: 1,
      error: { _tag: "Error", message: "config unreadable", exitCode: 1, causes: [] },
      lines: ["config unreadable"],
    },
    {
      kind: "coloured",
      exitCode: 1,
      error: { _tag: "Exit", message: "red alert", hint: "green hint", exitCode: 1, causes: ["yellow cause"] },
      lines: ["red alert", "green hint", "caused by: yellow cause"],
    },
    {
      kind: "text",
      exitCode: 1,
      error: { _tag: "Error", message: "plain text", exitCode: 1, causes: [] },
      lines: ["plain text"],
    },
    {
      kind: "cyclic",
      exitCode: 1,
      error: { _tag: "Error", message: "first", exitCode: 1, causes: ["second"] },
      lines: ["first", "caused by: second"],
    },
    {
      kind: "nameless",
      exitCode: 1,
      error: { _tag: "AggregateError", message: "AggregateError", exitCode: 1, causes: ["RangeError"] },
      lines: ["AggregateError", "caused by: RangeError"],
    },
    {
      kind: "structured",
      exitCode: STARTUP_EXIT_CODE,
      error: { _tag: "Exit", message: PAYLOAD, hint: PAYLOAD, exitCode: STARTUP_EXIT_CODE, causes: [PAYLOAD] },
      lines: [PAYLOAD, `caused by: ${PAYLOAD}`],
    },
    {
      kind: "bare",
      exitCode: 1,
      error: { _tag: "Error", message: "[Object: null prototype] {}", exitCode: 1, causes: [] },
      lines: ["[Object: null prototype] {}"],
    },
  ])(
    "renders $kind on stderr, returns its code and writes the document only in JSON mode",
    ({ kind, exitCode, error, lines }) => {
      const text = runScript(STARTUP_FAILURE, [kind, "text"]);
      const json = runScript(STARTUP_FAILURE, [kind, "json"]);

      expect(text).toMatchObject({ exitCode, stdout: "" });
      expect(json).toMatchObject({ exitCode, stdout: jsonDocument({ error }) });
      for (const line of lines) {
        expect(text.stderr).toContain(line);
        expect(json.stderr).toContain(line);
      }
    },
  );

  test("returns 0 for Cancel without rendering text", () => {
    expect(runScript(STARTUP_FAILURE, ["cancel", "text"])).toEqual({ exitCode: 0, stderr: "", stdout: "" });
    expect(runScript(STARTUP_FAILURE, ["cancel", "json"])).toEqual({
      exitCode: 0,
      stderr: "",
      stdout: jsonDocument({ error: { _tag: "Cancel", message: "Operation cancelled", exitCode: 0, causes: [] } }),
    });
  });
});
