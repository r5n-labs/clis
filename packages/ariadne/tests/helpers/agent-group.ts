import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { TestRepo } from "./git-repo";
import { alive } from "./process";
import { readLeaseFile, runDirectory } from "./run-queue";
import { POLL_SECONDS, WAIT_POLLS, waitFor } from "./workers";

type RecordedAgent = { pgid?: unknown; pid?: unknown; start?: unknown };

const SIGKILL = 9;
const FIRST_USER_PID = 2;
const PID = /^\d+$/;
const RECORD_POLLS = 200;
const RECORDED_GROUP_LINES = 3;

export const LEASE = '"$(git rev-parse --path-format=absolute --git-common-dir)/ari/run/tasks/$id.json"';

const RECORDED = `sed -n '/"agent": {/,/}/p' ${LEASE} 2>/dev/null | grep -c -e "\\"pid\\": $$," -e "\\"pgid\\": $$," -e '"start": "'`;

export const AWAIT_RECORDED_GROUP = [
  `recorded() { ${RECORDED}; }`,
  `lease_polls=0; until [ "$(recorded)" = ${RECORDED_GROUP_LINES} ] || [ $lease_polls -ge ${WAIT_POLLS} ]; do sleep ${POLL_SECONDS}; lease_polls=$((lease_polls+1)); done`,
  `[ "$(recorded)" = ${RECORDED_GROUP_LINES} ] || { echo "the lease of task $id never recorded the agent group $$ with its pid, process group and start token" >&2; exit 1; }`,
].join("; ");

export async function waitForRecordedGroup(
  repo: TestRepo,
  id: string,
  leaderFile: string,
  drivers: readonly number[],
): Promise<number> {
  try {
    await waitFor(
      () => PID.test(textOf(leaderFile)),
      `the agent of task "${id}" to write its pid to ${leaderFile}`,
      RECORD_POLLS,
    );
    const leader = Number(textOf(leaderFile));
    await waitFor(
      () => leaseRecordsGroup(repo, id, leader),
      `the lease of task "${id}" to record the agent group ${leader} with its pid, process group and start token`,
      RECORD_POLLS,
    );
    return leader;
  } catch (error) {
    stopUnrecorded(drivers, textOf(leaderFile));
    throw error;
  }
}

function leaseRecordsGroup(repo: TestRepo, id: string, leader: number): boolean {
  if (!existsSync(join(runDirectory(repo), "tasks", `${id}.json`))) return false;
  const agent = readLeaseFile(repo, id).agent as RecordedAgent | null;
  return agent?.pid === leader && agent.pgid === leader && typeof agent.start === "string" && agent.start.length > 0;
}

function stopUnrecorded(drivers: readonly number[], leader: string): void {
  const group = PID.test(leader) ? -Number(leader) : 0;
  for (const target of [...drivers, group]) {
    if (Math.abs(target) >= FIRST_USER_PID && alive(target)) process.kill(target, SIGKILL);
  }
}

function textOf(file: string): string {
  return existsSync(file) ? readFileSync(file, "utf8").trim() : "";
}
