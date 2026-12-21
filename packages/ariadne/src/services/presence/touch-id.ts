import { homedir } from "node:os";
import { onInterrupt } from "../interrupts";

export type TouchIdMode = "check" | "confirm" | "non-interactive";
export type TouchIdCommand = { argv: readonly string[]; env: Record<string, string>; timeoutMs: number };
export type TouchIdOutcome =
  | { status: "confirmed" }
  | { status: "refused"; detail: string }
  | { status: "unavailable"; detail: string };
export type TouchIdAvailability = { available: true } | { available: false; detail: string };
export type TouchIdProvider = {
  available: () => Promise<TouchIdAvailability>;
  confirm: (reason: string) => Promise<TouchIdOutcome>;
};

export const OSASCRIPT = "/usr/bin/osascript";
export const TOUCH_ID_TIMEOUT_MS = 60_000;
export const TOUCH_ID_PATH = "/usr/bin:/bin";
export const TOUCH_ID_SCRIPT = `ObjC.import("LocalAuthentication");
ObjC.import("Foundation");
function run(argv) {
  const mode = argv[0];
  const reason = argv[1];
  const limit = Number(argv[2]);
  const policy = $.LAPolicyDeviceOwnerAuthenticationWithBiometrics;
  const context = $.LAContext.alloc.init;
  const failure = Ref();
  const finish = (result) => {
    context.invalidate;
    return JSON.stringify(result);
  };
  if (!context.canEvaluatePolicyError(policy, failure)) {
    return finish({ ok: false, code: failure[0] ? Number(failure[0].code) : -1 });
  }
  if (mode === "check") return finish({ ok: true, code: 0 });
  if (mode === "non-interactive") context.interactionNotAllowed = true;
  const state = { done: false, ok: false, code: 0 };
  context.evaluatePolicyLocalizedReasonReply(policy, reason, (success, error) => {
    state.ok = success === true;
    state.code = success === true ? 0 : Number(error.code);
    state.done = true;
  });
  const deadline = Date.now() + limit;
  while (!state.done && Date.now() < deadline) {
    $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(0.05));
  }
  return finish(state.done ? { ok: state.ok, code: state.code } : { ok: false, code: "timeout" });
}`;

const DARWIN = "darwin";
const GRACE_MS = 1_000;
const SUCCESS = 0;
const TIMEOUT = "timeout";
const REFUSED_CODES: Readonly<Record<number, string>> = {
  [-1]: "the fingerprint was not recognised",
  [-2]: "the dialog was cancelled",
  [-3]: "the password fallback was chosen, which ari does not offer",
  [-4]: "the system cancelled the dialog",
  [-9]: "the dialog was cancelled",
};
const UNAVAILABLE_CODES: Readonly<Record<number, string>> = {
  [-5]: "no login password is set",
  [-6]: "Touch ID is not available here",
  [-7]: "no fingerprint is enrolled",
  [-8]: "Touch ID is locked after too many attempts",
  [-1004]: "no dialog can be shown from this session",
};

export function touchIdCommand(mode: TouchIdMode, reason: string): TouchIdCommand {
  const home = process.env.HOME === undefined || process.env.HOME === "" ? homedir() : process.env.HOME;
  const lang = process.env.LANG;
  const env: Record<string, string> = {
    HOME: home,
    PATH: TOUCH_ID_PATH,
    ...(lang === undefined ? {} : { LANG: lang }),
  };
  const argv = [OSASCRIPT, "-l", "JavaScript", "-e", TOUCH_ID_SCRIPT, mode, reason, String(TOUCH_ID_TIMEOUT_MS)];
  return { argv, env, timeoutMs: TOUCH_ID_TIMEOUT_MS };
}

export function touchIdOutcome(stdout: string, stderr: string, exitCode: number): TouchIdOutcome {
  const printed = parsedResult(stdout);
  if (exitCode !== SUCCESS || printed === null) {
    const said = stderr.trim() || stdout.trim() || `it exited with code ${exitCode}`;
    return { detail: `${OSASCRIPT} did not report a result: ${said}`, status: "unavailable" };
  }
  if (printed.ok) return { status: "confirmed" };
  if (printed.code === TIMEOUT) {
    return { detail: `nobody answered within ${TOUCH_ID_TIMEOUT_MS / 1_000} seconds`, status: "refused" };
  }
  const code = Number(printed.code);
  const refused = REFUSED_CODES[code];
  if (refused !== undefined) return { detail: refused, status: "refused" };
  return { detail: UNAVAILABLE_CODES[code] ?? `LocalAuthentication failed with code ${code}`, status: "unavailable" };
}

export async function runTouchId(mode: TouchIdMode, reason: string): Promise<TouchIdOutcome> {
  if (process.platform !== DARWIN) return { detail: "Touch ID needs macOS", status: "unavailable" };
  const { argv, env, timeoutMs } = touchIdCommand(mode, reason);
  const child = Bun.spawn([...argv], { env, stderr: "pipe", stdin: "ignore", stdout: "pipe" });
  const release = onInterrupt(() => child.kill());
  const timer = setTimeout(() => child.kill(), timeoutMs + GRACE_MS);
  try {
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    return touchIdOutcome(stdout, stderr, exitCode);
  } finally {
    clearTimeout(timer);
    release();
  }
}

export const touchIdProvider: TouchIdProvider = {
  available: async () => availability(await runTouchId("check", "")),
  confirm: (reason) => runTouchId("confirm", reason),
};

function availability(outcome: TouchIdOutcome): TouchIdAvailability {
  return outcome.status === "confirmed" ? { available: true } : { available: false, detail: outcome.detail };
}

function parsedResult(stdout: string): { ok: boolean; code: unknown } | null {
  try {
    const value: unknown = JSON.parse(stdout.trim());
    if (typeof value !== "object" || value === null || !("ok" in value) || typeof value.ok !== "boolean") return null;
    return { code: "code" in value ? value.code : null, ok: value.ok };
  } catch {
    return null;
  }
}
