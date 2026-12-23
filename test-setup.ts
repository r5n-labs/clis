import { afterEach, setDefaultTimeout } from "bun:test";

const TEST_TIMEOUT_MS = 30_000;
const STARTING_DIRECTORY = process.cwd();
const CI_IDENTITY_VARIABLES = ["ACTIONS_ID_TOKEN_REQUEST_TOKEN", "ACTIONS_ID_TOKEN_REQUEST_URL"];
const RUN_VARIABLE = "ARI_RUN";
const HOOK_SCOPE_VARIABLE = "ARI_HOOK_SCOPE";
const UPDATE_CHECK_VARIABLE = "ARI_UPDATE_CHECK";
const UPDATE_CHECK_OFF = "0";
const NETWORK_GIT_GUARD = [
  ["protocol.allow", "never"],
  ["protocol.file.allow", "user"],
] as const;

setDefaultTimeout(TEST_TIMEOUT_MS);

afterEach(() => process.chdir(STARTING_DIRECTORY));

for (const name of CI_IDENTITY_VARIABLES) delete process.env[name];

delete process.env[RUN_VARIABLE];

delete process.env[HOOK_SCOPE_VARIABLE];

process.env[UPDATE_CHECK_VARIABLE] = UPDATE_CHECK_OFF;

delete process.env.GIT_ALLOW_PROTOCOL;

const inheritedGitConfig = Number(process.env.GIT_CONFIG_COUNT ?? 0);
for (const [offset, [key, value]] of NETWORK_GIT_GUARD.entries()) {
  process.env[`GIT_CONFIG_KEY_${inheritedGitConfig + offset}`] = key;
  process.env[`GIT_CONFIG_VALUE_${inheritedGitConfig + offset}`] = value;
}
process.env.GIT_CONFIG_COUNT = String(inheritedGitConfig + NETWORK_GIT_GUARD.length);
