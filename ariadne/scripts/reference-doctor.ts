import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Act } from "./reference-guard";
import { HOME_REFUSAL, ownEnvironment } from "./reference-import";
import { loadSource } from "./reference-kit";

type Variables = Record<string, string>;
type Check = (root: string, ...args: string[]) => unknown;
type Places = { home: string; project: string; state: string };
type Fields = Record<string, unknown>;
type Told = { detail: string };

const RECEIPTS = ".ari/receipts";
const LEASE = ".git/ari/run/tasks/a.json";
const GROUP_MARK = "<group>";
const LONG_SLEEP = "sleep 60";
const SEPARATOR = "; ";
const UNREADABLE = " cannot be read";

const withoutWords = <T extends Told>(check: T): T => ({
  ...check,
  detail: check.detail
    .split(SEPARATOR)
    .map((part) => (part.includes(UNREADABLE) ? part.slice(0, part.indexOf(UNREADABLE) + UNREADABLE.length) : part))
    .join(SEPARATOR),
});

async function checks(): Promise<Record<string, Check>> {
  const { checkMemory } = await loadSource("services/doctor/memory.ts");
  const { runStateChecks } = await loadSource("services/doctor/run-state.ts");
  const { checkSigning } = await loadSource("services/doctor/signing.ts");
  const { checkSnapshots } = await loadSource("services/doctor/snapshots.ts");
  const { checkTasks } = await loadSource("services/doctor/tasks.ts");
  const { checkUpdate } = await loadSource("services/doctor/update.ts");
  const { readConfig } = await loadSource("services/store.ts");
  return {
    memory: checkMemory,
    run: (root) => runStateChecks(root, readConfig(root)),
    signing: (root) => checkSigning(root, readConfig(root)),
    snapshots: async (root) => withoutWords(await checkSnapshots(root)),
    tasks: (root) => checkTasks(root, readConfig(root)),
    update: (_root, current) => checkUpdate(current, process.env),
  };
}

function refusedOutside(given: Variables): NodeJS.ProcessEnv {
  try {
    return ownEnvironment(given);
  } catch {
    throw new Error(HOME_REFUSAL);
  }
}

async function withAgentGroup(root: string, how: string, run: Check): Promise<unknown> {
  const { startToken } = await loadSource("services/process-identity.ts");
  const hasLeader = how !== "left";
  const ready = join(root, "../member");
  const script = `${LONG_SLEEP} & echo $! >'${ready}'; ${hasLeader ? "wait" : "exit 0"}`;
  const leader = Bun.spawn(["/bin/sh", "-c", script], { detached: true, stdio: ["ignore", "ignore", "ignore"] });
  const { pid } = leader;
  try {
    if (!hasLeader) await leader.exited;
    while (!existsSync(ready)) Bun.sleepSync(1);
    const lease = JSON.parse(readFileSync(join(root, LEASE), "utf8")) as Fields;
    const agent = { ...(lease.agent as Fields), pgid: pid, pid, start: hasLeader ? startToken(pid) : "gone" };
    const holder = how === "held" ? { pid: process.pid, start: startToken(process.pid) } : {};
    writeFileSync(join(root, LEASE), JSON.stringify({ ...lease, ...holder, agent }));
    const told = JSON.stringify(await run(root));
    return JSON.parse(told.replace(new RegExp(`(group |-g |-- -)${pid}\\b`, "g"), `$1${GROUP_MARK}`));
  } finally {
    process.kill(-pid, "SIGKILL");
    await leader.exited;
  }
}

export async function doctorActs(): Promise<Record<string, (root: string, ...args: never[]) => unknown>> {
  const known = await checks();
  return {
    doctor: async (root: string, given: Variables, name: string, ...args: string[]) => {
      const before = process.env;
      process.env = refusedOutside(given);
      try {
        const [kind, how] = name.split(" ");
        const check = known[kind ?? ""];
        if (check === undefined) throw new Error(`No check ${name}`);
        return await (how === undefined ? check(root, ...args) : withAgentGroup(root, how, check));
      } finally {
        process.env = before;
      }
    },
  };
}

export async function setupChecks({ home, project, state }: Places): Promise<Record<string, Act>> {
  const { checkReceipts } = await loadSource("services/doctor/receipts.ts");
  const { checkUserSetup } = await loadSource("services/doctor/user-setup.ts");
  const bases: Record<string, unknown> = {
    project: { base: project, receipts: state, scope: "project" },
    user: { base: home, receipts: join(home, RECEIPTS), scope: "user" },
  };
  return {
    checkReceipts: (...scopes: string[]) => checkReceipts(scopes.map((scope) => bases[scope])),
    checkUserSetup: (now: string) => checkUserSetup(process.env, Date.parse(now)).map(withoutWords),
  };
}
