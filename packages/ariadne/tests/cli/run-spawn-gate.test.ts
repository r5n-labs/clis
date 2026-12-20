import { describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnAri } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { alive } from "../helpers/process";
import {
  basicContract,
  type QueueAgent,
  queueAgent,
  readyTasks,
  runAll,
  runDirectory,
  taskOf,
  WRITE_OWN_FILE,
} from "../helpers/run-queue";
import { PAUSE_SECONDS, waitFor } from "../helpers/workers";

const EXECUTABLE_MODE = 0o755;
const MS_PER_SECOND = 1000;
const PS_START_TOKENS = !existsSync("/proc/self/stat");

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

type Shim = { directory: string; target: string };

function killAtAgentStartToken(): Shim {
  const directory = join(repo.parent, "ps-shim");
  const target = join(repo.parent, "ps-target");
  const real = Bun.which("ps") ?? "/bin/ps";
  mkdirSync(directory, { recursive: true });
  const script = [
    "#!/bin/sh",
    'for last in "$@"; do :; done',
    'case "$*" in',
    `  *lstart=*) if [ ! -e '${target}' ] && [ "$('${real}' -o ppid= -p "$last" 2>/dev/null | tr -d ' ')" = "$PPID" ]; then echo "$last" > '${target}'; kill -9 $PPID; exit 1; fi ;;`,
    "esac",
    `exec '${real}' "$@"`,
    "",
  ].join("\n");
  writeFileSync(join(directory, "ps"), script);
  chmodSync(join(directory, "ps"), EXECUTABLE_MODE);
  return { directory, target };
}

async function oneTask(script: string): Promise<QueueAgent> {
  const agent = queueAgent(repo, script);
  await repo.commitAll("agent");
  await readyTasks(repo, [basicContract("a")]);
  return agent;
}

describe("a task agent under a lease", () => {
  test.skipIf(!PS_START_TOKENS)(
    "never starts its program when the run dies before the lease names its group",
    async () => {
      const agent = await oneTask(WRITE_OWN_FILE);
      const shim = killAtAgentStartToken();

      const first = spawnAri(repo, ["run", "--all", "--json"], {
        env: { PATH: `${shim.directory}:${process.env.PATH ?? ""}` },
      });
      await first.exited;
      expect(first.signalCode).toBe("SIGKILL");
      const gated = Number(readFileSync(shim.target, "utf8").trim());
      await waitFor(() => !alive(gated), "the gated agent process to end");
      await Bun.sleep(PAUSE_SECONDS * MS_PER_SECOND);
      expect(agent.turns()).toHaveLength(0);

      const next = await runAll(repo);

      expect(taskOf(next.report, "a").outcome).toBe("integrated");
      expect(agent.turns()).toHaveLength(1);
      expect(alive(gated)).toBe(false);
    },
  );

  test("finds its own group in the lease when its program starts", async () => {
    const lease = join(runDirectory(repo), "tasks", "a.json");
    const unnamed = join(repo.parent, "unnamed");
    await oneTask(`grep -Eq '"pid": ?'"$$"',' '${lease}' || : > '${unnamed}'; ${WRITE_OWN_FILE}`);

    const run = await runAll(repo);

    expect(taskOf(run.report, "a").outcome).toBe("integrated");
    expect(existsSync(unnamed)).toBe(false);
  });
});
