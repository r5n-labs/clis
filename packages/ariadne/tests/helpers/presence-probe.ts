import { Cancel, Exit } from "@r5n/cli-core";
import { confirmPresence } from "../../src/services/presence/confirm";
import { resolvePresence } from "../../src/services/presence/method";
import { applyTestPresence, PROBE_DIGEST, PROBE_KEPT, PROBE_REASON, PROBE_SCREEN } from "./presence";

applyTestPresence();
try {
  const choice = await resolvePresence(process.cwd());
  const request = { digest: PROBE_DIGEST, kept: PROBE_KEPT, reason: PROBE_REASON, screen: PROBE_SCREEN };
  const { method } = await confirmPresence(choice, request);
  process.stdout.write(`${JSON.stringify({ method })}\n`);
} catch (error) {
  if (!(error instanceof Exit) && !(error instanceof Cancel)) throw error;
  process.stderr.write(`${error.message}\n`);
  process.stdout.write(`${JSON.stringify({ error: error._tag })}\n`);
  process.exitCode = 1;
}
