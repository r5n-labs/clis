import fs from "node:fs";
import { basename, dirname, join } from "node:path";
import { checkout, inputs, loadSource, type Query } from "./reference-kit";

const GUARD_MARK = ".break";
const DECIMAL_RADIX = 10;
const POLL_MS = 5;
const AGED_RACE_STEP_MS = 4;
const AGED_LIMIT_MS = 60_000;

const locks = () => loadSource("services/record-lock.ts");

function awaitFile(path: string): void {
  while (!fs.existsSync(path)) Bun.sleepSync(POLL_MS);
}

function holdsGuard(lock: string): boolean {
  const names = fs.readdirSync(dirname(lock));
  return names
    .filter((name) => name.startsWith(basename(lock)) && name.includes(GUARD_MARK))
    .some((name) => {
      const text = fs.readFileSync(join(dirname(lock), name), "utf8");
      return Number.parseInt(text, DECIMAL_RADIX) === process.pid;
    });
}

export const lockQueries: Record<string, Query> = {
  "lock-hold": async () => {
    const [lock = "", control = "", name = "", pauses = "", lockPid = "", guardPid = ""] = inputs;
    const { withLock } = await locks();
    const pending = new Set(pauses.split(","));
    const pause = (point: string): void => {
      if (!pending.delete(point)) return;
      fs.writeFileSync(join(control, `${name}.${point}`), "");
      awaitFile(join(control, `${name}.${point}.go`));
    };
    const kill = process.kill.bind(process);
    process.kill = (pid, signal) => {
      try {
        return kill(pid, signal);
      } catch (error) {
        if (signal === 0 && String(pid) === guardPid) pause("guard");
        if (signal === 0 && String(pid) === lockPid && holdsGuard(lock)) pause("remove");
        throw error;
      }
    };
    withLock(lock, "the test record", () => {
      const inside = fs.readdirSync(control).filter((entry) => entry.endsWith(".in"));
      const overlap = `${name} entered while ${inside.join(", ")} held`;
      if (inside.length > 0) fs.writeFileSync(join(control, "overlap"), overlap);
      fs.writeFileSync(join(control, `${name}.in`), "");
      awaitFile(join(control, `${name}.release`));
      fs.unlinkSync(join(control, `${name}.in`));
    });
    return "";
  },
  "lock-race": async () => {
    const [lock = "", counter = "", rounds = ""] = inputs;
    const { withLock } = await locks();
    for (let round = 0; round < Number(rounds); round += 1) {
      withLock(lock, "the counter", () => {
        fs.writeFileSync(counter, String(Number(fs.readFileSync(counter, "utf8")) + 1));
      });
    }
    return "";
  },
  "aged-race": async () => {
    const [directory = "", control = "", owner = "", count = "", start = ""] = inputs;
    const { acquireLockFile } = await import(join(checkout, "packages/core/src/util/file-lock.ts"));
    const isStale = (holder: { modifiedMs: number }) => Date.now() - holder.modifiedMs > AGED_LIMIT_MS;
    const won: number[] = [];
    for (let i = 0; i < Number(count); i += 1) {
      while (Date.now() < Number(start) + i * AGED_RACE_STEP_MS);
      const lock = join(directory, `${i}.lock`);
      if (acquireLockFile(lock, { isStale, owner, pollMs: 10, timeoutMs: 0 })) won.push(i);
    }
    fs.writeFileSync(join(control, `won-${owner}`), won.join(" "));
    return "";
  },
  "record-race": async () => {
    const [root = "", state = "", id = "", rounds = ""] = inputs;
    const { updateRecord } = await loadSource("services/store.ts");
    for (let round = 0; round < Number(rounds); round += 1) {
      updateRecord(root, state, id, (record: { attempts: number }) => ({ ...record, attempts: record.attempts + 1 }));
    }
    return "";
  },
};
