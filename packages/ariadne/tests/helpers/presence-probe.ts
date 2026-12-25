import { Exit } from "@r5n/cli-core";
import { confirmPresence } from "../../src/services/presence/confirm";
import { resolvePresence } from "../../src/services/presence/method";
import { applyTestPresence, PROBE_DIGEST, PROBE_LINE, PROBE_REASON } from "./presence";

applyTestPresence();
try {
  const choice = await resolvePresence(process.cwd());
  const request = { digest: PROBE_DIGEST, lines: [PROBE_LINE], reason: PROBE_REASON };
  const { method } = await confirmPresence(choice, request);
  process.stdout.write(`${JSON.stringify({ method })}\n`);
} catch (error) {
  if (!(error instanceof Exit)) throw error;
  process.stderr.write(`${error.message}\n`);
  process.stdout.write(`${JSON.stringify({ error: error._tag })}\n`);
  process.exitCode = 1;
}
