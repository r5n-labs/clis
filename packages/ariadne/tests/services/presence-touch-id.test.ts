import { afterEach, describe, expect, test } from "bun:test";
import {
  OSASCRIPT,
  runTouchId,
  TOUCH_ID_PATH,
  TOUCH_ID_SCRIPT,
  TOUCH_ID_TIMEOUT_MS,
  touchIdCommand,
  touchIdOutcome,
} from "../../src/services/presence/touch-id";

const DARWIN = process.platform === "darwin";
const HOSTILE_REASON = '"); Application("Terminal").doScript("touch /tmp/x"); ("';
const SAVED = { LANG: process.env.LANG, PATH: process.env.PATH };
const ALLOWED_ENV = ["HOME", "LANG", "PATH"];
const POLICY_NAMES = /LAPolicy\w+/g;

afterEach(() => {
  for (const [name, value] of Object.entries(SAVED)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

function printed(ok: boolean, code: number | string): string {
  return `${JSON.stringify({ code, ok })}\n`;
}

describe("the Touch ID command", () => {
  test("runs the absolute osascript with the constant script and passes the mode and the reason as arguments", () => {
    process.env.PATH = "/somewhere/else:relative/bin";
    const command = touchIdCommand("confirm", HOSTILE_REASON);
    expect(command.argv).toEqual([
      "/usr/bin/osascript",
      "-l",
      "JavaScript",
      "-e",
      TOUCH_ID_SCRIPT,
      "confirm",
      HOSTILE_REASON,
      "60000",
    ]);
    expect(OSASCRIPT).toBe("/usr/bin/osascript");
    expect(TOUCH_ID_SCRIPT).not.toContain("doScript");
    expect(touchIdCommand("check", "other").argv[4]).toBe(TOUCH_ID_SCRIPT);
    expect(command.timeoutMs).toBe(60_000);
    expect(TOUCH_ID_TIMEOUT_MS).toBe(60_000);
  });

  test("gives the script only HOME, a fixed PATH and LANG", () => {
    process.env.LANG = "en_GB.UTF-8";
    const command = touchIdCommand("confirm", "reason");
    expect(Object.keys(command.env).sort()).toEqual(ALLOWED_ENV);
    expect(command.env.PATH).toBe("/usr/bin:/bin");
    expect(TOUCH_ID_PATH).toBe("/usr/bin:/bin");
    expect(command.env.LANG).toBe("en_GB.UTF-8");
    delete process.env.LANG;
    expect(Object.keys(touchIdCommand("confirm", "reason").env).sort()).toEqual(["HOME", "PATH"]);
  });

  test("asks for biometrics only and releases the context", () => {
    expect([...new Set(TOUCH_ID_SCRIPT.match(POLICY_NAMES))]).toEqual([
      "LAPolicyDeviceOwnerAuthenticationWithBiometrics",
    ]);
    for (const part of ["canEvaluatePolicyError", "evaluatePolicyLocalizedReasonReply", "runUntilDate", "invalidate"]) {
      expect(TOUCH_ID_SCRIPT).toContain(part);
    }
  });
});

describe("what the script reports", () => {
  test("a success confirms", () => {
    expect(touchIdOutcome(printed(true, 0), "", 0)).toEqual({ status: "confirmed" });
  });

  for (const [code, detail] of [
    [-1, "the fingerprint was not recognised"],
    [-2, "the dialog was cancelled"],
    [-3, "the password fallback was chosen, which ari does not offer"],
    [-4, "the system cancelled the dialog"],
    [-9, "the dialog was cancelled"],
    ["timeout", "nobody answered within 60 seconds"],
  ] as const) {
    test(`code ${code} is refused`, () => {
      expect(touchIdOutcome(printed(false, code), "", 0)).toEqual({ detail, status: "refused" });
    });
  }

  for (const [code, detail] of [
    [-5, "no login password is set"],
    [-6, "Touch ID is not available here"],
    ["-7", "no fingerprint is enrolled"],
    [-8, "Touch ID is locked after too many attempts"],
    ["-1004", "no dialog can be shown from this session"],
    [-42, "LocalAuthentication failed with code -42"],
  ] as const) {
    test(`code ${code} is unavailable`, () => {
      expect(touchIdOutcome(printed(false, code), "", 0)).toEqual({ detail, status: "unavailable" });
    });
  }

  test("a failed or unreadable run is unavailable", () => {
    expect(touchIdOutcome("", "execution error: boom", 1)).toEqual({
      detail: "/usr/bin/osascript did not report a result: execution error: boom",
      status: "unavailable",
    });
    expect(touchIdOutcome("yes", "", 0).status).toBe("unavailable");
    expect(touchIdOutcome('{"ok":"yes"}', "", 0).status).toBe("unavailable");
  });
});

describe("the real script, without a dialog", () => {
  test.if(DARWIN)("its check mode reports availability and never a refusal", async () => {
    const outcome = await runTouchId("check", "");
    expect(["confirmed", "unavailable"]).toContain(outcome.status);
  });

  test.if(DARWIN)("its non-interactive mode reaches the reply and ends without a dialog", async () => {
    const outcome = await runTouchId("non-interactive", "ari: probe");
    expect(outcome.status).toBe("unavailable");
  });

  test.if(!DARWIN)("is unavailable off macOS", async () => {
    expect(await runTouchId("check", "")).toEqual({ detail: "Touch ID needs macOS", status: "unavailable" });
  });
});
