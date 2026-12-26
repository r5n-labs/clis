// Hydra 2 ran on Bun. The launchd and systemd definitions that it installed run this file with Bun
// until `hydra service install` writes them again, so it has to stay and start the native Hydra.
const { spawn } = require("node:child_process");
const { constants } = require("node:os");
const { join } = require("node:path");

const FORWARDED = ["SIGHUP", "SIGINT", "SIGTERM"];
const RAISED = [...FORWARDED, "SIGKILL"];
const SIGNAL_EXIT_BASE = 128;
const RAISE_TIMEOUT_MS = 1000;

const launcher = join(__dirname, "..", "bin", "hydra");
const hydra = spawn("/bin/sh", [launcher, ...process.argv.slice(2)], { stdio: "inherit" });

for (const signal of FORWARDED) process.on(signal, () => hydra.kill(signal));

hydra.on("error", (error) => {
  console.error(`hydra: cannot start ${launcher}: ${error.message}`);
  process.exit(1);
});

hydra.on("exit", (code, signal) => {
  if (signal === null) process.exit(code);
  const signalExit = SIGNAL_EXIT_BASE + constants.signals[signal];
  if (!RAISED.includes(signal)) process.exit(signalExit);
  process.removeAllListeners(signal);
  process.kill(process.pid, signal);
  setTimeout(() => process.exit(signalExit), RAISE_TIMEOUT_MS);
});
