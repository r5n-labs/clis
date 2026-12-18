import { describe, expect, test } from "bun:test";
import { startToken } from "../../src/services/process-identity";
import { processSpace } from "../../src/services/process-space";
import { ari } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { queueAgent, runAll, runAllRefused, WRITE_OWN_FILE, writeLockFile } from "../helpers/run-queue";

type Check = { name: string; status: string; detail: string; hint: string | null };

const HERE = processSpace();
const ELSEWHERE = "0".repeat(64);
const RENAMED_HOST = "renamed-host";
const OTHER_HOST = "build-host-elsewhere";
const DEAD_PID = 999_999;

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

async function withAgent(): Promise<void> {
  queueAgent(repo, WRITE_OWN_FILE);
  await repo.commitAll("agent");
}

describe.skipIf(HERE === null)("the run lock of this process space", () => {
  test("is taken over when its run is dead, although it names the host before a rename", async () => {
    await withAgent();
    writeLockFile(repo, { host: RENAMED_HOST, pid: DEAD_PID, processSpace: HERE });

    const taken = await runAll(repo);

    expect(taken.exitCode).toBe(0);
    expect(taken.report.recovered).toContainEqual(expect.objectContaining({ kind: "lock" }));
  });

  test("is refused as a live run here when its run lives, under another host name", async () => {
    await withAgent();
    writeLockFile(repo, { host: RENAMED_HOST, pid: process.pid, processSpace: HERE, start: startToken(process.pid) });

    const refused = await runAllRefused(repo);

    expect(refused.error._tag).toBe("RunInProgress");
    expect(refused.error.message).not.toContain("on host");
    expect(refused.error.hint).toBe("Wait for it, or run 'ari run --report' to follow it");
  });

  test("is refused as another machine's when both its process space and its host differ", async () => {
    await withAgent();
    const path = writeLockFile(repo, { host: OTHER_HOST, pid: DEAD_PID, processSpace: ELSEWHERE });

    const refused = await runAllRefused(repo);

    expect(refused.error._tag).toBe("RunInProgress");
    expect(refused.error.message).toContain(`on host ${OTHER_HOST}`);
    expect(refused.error.hint).toBe(`If no ari run is running on ${OTHER_HOST}, delete ${path}`);
  });

  test("is reported by ari doctor as this machine's dead run under a renamed host", async () => {
    writeLockFile(repo, { host: RENAMED_HOST, pid: DEAD_PID, processSpace: HERE });

    const result = await ari(repo, ["doctor", "--json"]);
    const checks = (JSON.parse(result.stdout) as { checks: Check[] }).checks;

    const lock = checks.find((check) => check.name === "run lock");
    expect(lock?.status).toBe("warn");
    expect(lock?.detail).toContain(`whose process ${DEAD_PID} is gone`);
    expect(lock?.detail).not.toContain(RENAMED_HOST);
  });
});
