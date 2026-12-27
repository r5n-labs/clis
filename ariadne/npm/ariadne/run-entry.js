// Up to 0.18 Ariadne was this file and ran on Bun. An `ari run` that started then goes on after an
// update, and starts its workers and its passes with Bun and this path. A worker takes over a task only
// when its parent is the run that holds the lease, so this process has to become the native ari: a child
// of it would have another parent.
const { constants } = require("node:os");
const { join } = require("node:path");

const C_LIBRARIES = { darwin: "libSystem.B.dylib", linux: "libc.so.6" };
const IGNORED_BY_BUN = ["SIGPIPE", "SIGXFSZ"];
const DEFAULT_ACTION = null;
const LIST_END = 0n;

const launcher = join(__dirname, "..", "bin", "ariadne");

try {
  const { dlopen, ptr } = require("bun:ffi");
  const { symbols: system } = dlopen(C_LIBRARIES[process.platform], {
    execv: { args: ["ptr", "ptr"], returns: "i32" },
    signal: { args: ["i32", "ptr"], returns: "ptr" },
  });
  const words = ["/bin/sh", launcher, ...process.argv.slice(2)].map((word) => Buffer.from(`${word}\0`));
  const list = new BigUint64Array([...words.map((word) => BigInt(ptr(word))), LIST_END]);
  for (const name of IGNORED_BY_BUN) system.signal(constants.signals[name], DEFAULT_ACTION);
  system.execv(ptr(words[0]), ptr(list));
  console.error(`ari: the system did not start ${launcher}; start 'ari' again`);
} catch (error) {
  const [reason] = error.message.split("\n");
  console.error(`ari: cannot start ${launcher} from Bun ${process.versions.bun}: ${reason}; start 'ari' again`);
}
process.exit(1);
