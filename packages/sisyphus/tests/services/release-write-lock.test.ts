import { describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { runProcess, tempDirectoryFactory } from "@r5n/cli-core/testing";

const EXECUTABLE_MODE = 0o755;
const LOCK_CYCLES = 4;
const WRITE_LOCK_PATH = resolve(import.meta.dir, "../../src/services/release-ledger/write-lock.ts");
const makeRoot = tempDirectoryFactory("sisyphus-write-lock-");

describe("release ledger write lock", () => {
  test.skipIf(process.platform !== "darwin")(
    "identifies its own process once rather than spawning ps for every lock",
    async () => {
      const root = makeRoot();
      const bin = join(root, "bin");
      const log = join(root, "ps-calls");
      const ledger = join(root, "ledger");
      mkdirSync(bin);
      mkdirSync(ledger);
      writeFileSync(log, "");
      writeFileSync(join(bin, "ps"), `#!/bin/sh\nprintf '%s\\n' "$*" >> ${JSON.stringify(log)}\nexec /bin/ps "$@"\n`, {
        mode: EXECUTABLE_MODE,
      });
      const source = `
import { acquireLedgerWriteLock, releaseLedgerWriteLock } from ${JSON.stringify(WRITE_LOCK_PATH)};
for (let cycle = 0; cycle < ${LOCK_CYCLES}; cycle++) {
  await releaseLedgerWriteLock(await acquireLedgerWriteLock(${JSON.stringify(ledger)}));
}
console.log("done");
`;
      const { stderr, stdout } = await runProcess([process.execPath, "--eval", source], {
        env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
      });

      expect({ stderr, stdout: stdout.trim() }).toEqual({ stderr: "", stdout: "done" });
      expect(readFileSync(log, "utf8").split("\n").filter(Boolean)).toHaveLength(1);
    },
  );
});
