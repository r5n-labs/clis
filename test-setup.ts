import { CString, dlopen, type Pointer, read } from "bun:ffi";
import { afterEach, setDefaultTimeout } from "bun:test";
import { readFileSync } from "node:fs";

const TEST_TIMEOUT_MS = 30_000;
const BUN_DEFAULT_TIMEOUT_MS = 5_000;
const TIMEOUT_FLAG = /\s--timeout[\s=](\d+)/;
const LINUX_COMMAND_LINE = "/proc/self/cmdline";
const MACOS_SYSTEM_LIBRARY = "/usr/lib/libSystem.B.dylib";
const POINTER_BYTES = 8;
const STARTING_DIRECTORY = process.cwd();
const CI_IDENTITY_VARIABLES = ["ACTIONS_ID_TOKEN_REQUEST_TOKEN", "ACTIONS_ID_TOKEN_REQUEST_URL"];
const RUN_VARIABLE = "ARI_RUN";
const HOOK_SCOPE_VARIABLE = "ARI_HOOK_SCOPE";
const AGENT_VARIABLES = [
  "CLAUDECODE",
  "CODEX_THREAD_ID",
  "CODEX_CI",
  "CODEX_SANDBOX",
  "GEMINI_CLI",
  "COPILOT_CLI",
  "CURSOR_AGENT",
  "OPENCODE",
  "AI_AGENT",
];
const UPDATE_CHECK_VARIABLE = "ARI_UPDATE_CHECK";
const UPDATE_CHECK_OFF = "0";
const NETWORK_GIT_GUARD = [
  ["protocol.allow", "never"],
  ["protocol.file.allow", "user"],
] as const;

function macosCommandLine(): string {
  const { symbols } = dlopen(MACOS_SYSTEM_LIBRARY, { _NSGetArgc: { returns: "ptr" }, _NSGetArgv: { returns: "ptr" } });
  const count = symbols._NSGetArgc();
  const values = symbols._NSGetArgv();
  if (!count || !values) throw new Error(`${MACOS_SYSTEM_LIBRARY} returned no process arguments`);
  const first = read.ptr(values);
  return Array.from(
    { length: read.i32(count) },
    (_, index) => new CString(read.ptr(first, index * POINTER_BYTES) as Pointer),
  ).join(" ");
}

function commandLine(): string {
  try {
    return process.platform === "darwin"
      ? macosCommandLine()
      : readFileSync(LINUX_COMMAND_LINE, "utf8").replaceAll("\0", " ");
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.warn(
      `test-setup.ts: could not read this run's command line, so an explicit --timeout gives way to ${TEST_TIMEOUT_MS} ms: ${reason}`,
    );
    return "";
  }
}

const requestedTimeoutMs = Number(commandLine().match(TIMEOUT_FLAG)?.[1] ?? BUN_DEFAULT_TIMEOUT_MS);
if (requestedTimeoutMs === BUN_DEFAULT_TIMEOUT_MS) setDefaultTimeout(TEST_TIMEOUT_MS);

afterEach(() => process.chdir(STARTING_DIRECTORY));

for (const name of CI_IDENTITY_VARIABLES) delete process.env[name];

delete process.env[RUN_VARIABLE];

delete process.env[HOOK_SCOPE_VARIABLE];

for (const name of AGENT_VARIABLES) delete process.env[name];

process.env[UPDATE_CHECK_VARIABLE] = UPDATE_CHECK_OFF;

delete process.env.GIT_ALLOW_PROTOCOL;

const inheritedGitConfig = Number(process.env.GIT_CONFIG_COUNT ?? 0);
for (const [offset, [key, value]] of NETWORK_GIT_GUARD.entries()) {
  process.env[`GIT_CONFIG_KEY_${inheritedGitConfig + offset}`] = key;
  process.env[`GIT_CONFIG_VALUE_${inheritedGitConfig + offset}`] = value;
}
process.env.GIT_CONFIG_COUNT = String(inheritedGitConfig + NETWORK_GIT_GUARD.length);
