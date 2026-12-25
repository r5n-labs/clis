import fs from "node:fs";
import { join } from "node:path";

const [checkout = "", query = "", ...inputs] = process.argv.slice(2);
const HYDRA_SOURCE = "packages/hydra/src";
const FILE_LOCK_SOURCE = "packages/core/src/util/file-lock.ts";
const LOCK = "x.lock";
const RECORDS_LOCK = "runner-records.lock";

const load = (path: string) => import(join(checkout, path));
const loadSource = (path: string) => load(join(HYDRA_SOURCE, path));
const input = (index: number) => JSON.parse(inputs[index] ?? "null");

function failure(error: unknown): string {
  const { exitCode, hint, message } = error as { exitCode?: number; hint?: string; message: string };
  return JSON.stringify([message, hint ?? "", exitCode ?? 1]);
}

function outcome(run: () => unknown): string {
  try {
    return JSON.stringify(run());
  } catch (error) {
    return failure(error);
  }
}

function eachCase<T>(run: (value: T) => unknown): string {
  return input(0)
    .map((value: T) => outcome(() => run(value)))
    .join("\n");
}

const queries: Record<string, () => Promise<string> | string> = {
  "config-loads": async () => {
    const { configFailure, loadConfig } = await loadSource("config/load.ts");
    const home = join(process.cwd(), "loads");
    fs.mkdirSync(home);
    return eachCase((text: string) => {
      fs.writeFileSync(join(home, "config.json"), text);
      const failed = configFailure(loadConfig(home));
      if (failed) throw failed;
      return "ok";
    }).replaceAll(home, "<home>");
  },
  "guard-names": async () => {
    const { acquireLockFile } = await load(FILE_LOCK_SOURCE);
    const statFile = fs.fstatSync;
    return input(0)
      .map(([content, ino, mtimeNs]: [string, string, string]) => {
        const guards: string[] = [];
        fs.writeFileSync(LOCK, content);
        Object.assign(fs, { fstatSync: () => ({ ino: BigInt(ino), mtimeNs: BigInt(mtimeNs) }) });
        const isStale = () => {
          guards.push(...fs.readdirSync(".").filter((name) => name.includes(".break-")));
          return true;
        };
        acquireLockFile(LOCK, { isStale, owner: "me", pollMs: 1, timeoutMs: 0 });
        Object.assign(fs, { fstatSync: statFile });
        fs.rmSync(LOCK);
        return guards.join(" ");
      })
      .join("\n");
  },
  homes: async () => {
    const { resolveHome } = await loadSource("home.ts");
    return eachCase(({ args, home }: { args: string[]; home: string | null }) => {
      const found = resolveHome(args, { HOME: "/home/ada", HYDRA_HOME: home ?? undefined });
      return [found.home, found.source, found.argv];
    });
  },
  "job-hook-settings": async () => {
    const { resolveJobHooks } = await loadSource("providers/job-hooks.ts");
    return eachCase((text: string) => resolveJobHooks(JSON.parse(text)));
  },
  "record-many": async () => {
    const { loadConfig } = await loadSource("config/load.ts");
    const { recordRunner } = await loadSource("runner-records.ts");
    const record = { directory: "/srv/runners/x", profile: "typescript" };
    fs.writeFileSync("typescript.ready", "");
    for (let id = 0; id < Number(inputs[0]); id++) {
      await recordRunner(loadConfig(process.cwd()), { ...record, id: String(id) });
    }
    fs.writeFileSync("typescript.done", "");
    return "";
  },
  "record-runners": async () => {
    const { loadConfig } = await loadSource("config/load.ts");
    const records = await loadSource("runner-records.ts");
    const [config, first, second] = [loadConfig(process.cwd()), input(0), input(1)];
    await records.recordRunner(config, first);
    await records.recordRunner(config, second);
    await records.setDesiredState(config, first.profile, [first.id], "stopped");
    await records.recordRunner(config, { ...second, agentId: 77 });
    await records.dropRunnerRecords(config, "ci", ["gone"]);
    return fs.readFileSync("config.json", "utf8");
  },
  "runner-counts": async () => {
    const { parseRunnerCount } = await loadSource("utils.ts");
    return eachCase((text: string) => parseRunnerCount(text));
  },
  "runner-prefixes": async () => {
    const { parseRunnerNamePrefix } = await loadSource("utils.ts");
    return eachCase((text: string) => parseRunnerNamePrefix(text));
  },
  "try-records-lock": async () => {
    const { acquireLockFile, releaseLockFile } = await load(FILE_LOCK_SOURCE);
    const staleMs = Number(inputs[0]);
    const isStale = ({ modifiedMs }: { modifiedMs: number }) => Date.now() - modifiedMs > staleMs;
    const taken = acquireLockFile(RECORDS_LOCK, { isStale, owner: "me", pollMs: 1, timeoutMs: 0 });
    releaseLockFile(RECORDS_LOCK, "me");
    return taken ? "taken" : "held";
  },
};

const answer = queries[query];
if (!answer) throw new Error(`Unknown query ${query}, expected one of ${Object.keys(queries).join(", ")}`);
process.stdout.write(await answer(), () => process.exit(0));
