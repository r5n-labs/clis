import { writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { haltIfInterrupted, onInterrupt } from "../../src/services/interrupts";
import { git } from "../../src/services/run-queue/git";

const CLEANUP_MS = 300;
const HANDLER_MS = 50;
const HALT = "halt";
const GIT = "git";

const [marker = "", mode = HALT] = process.argv.slice(2);

onInterrupt(() => Bun.sleep(CLEANUP_MS));
if (mode === GIT) await git(dirname(marker), ["status"]).catch(() => null);
else await afterOwnSignal();
writeFileSync(marker, "the code after the signal ran\n");

async function afterOwnSignal(): Promise<void> {
  process.kill(process.pid, "SIGTERM");
  await Bun.sleep(HANDLER_MS);
  if (mode === HALT) await haltIfInterrupted();
}
