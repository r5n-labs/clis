import { setDefaultTimeout } from "bun:test";

const TEST_TIMEOUT_MS = 30_000;
const CI_IDENTITY_VARIABLES = ["ACTIONS_ID_TOKEN_REQUEST_TOKEN", "ACTIONS_ID_TOKEN_REQUEST_URL"];

setDefaultTimeout(TEST_TIMEOUT_MS);

for (const name of CI_IDENTITY_VARIABLES) delete process.env[name];
