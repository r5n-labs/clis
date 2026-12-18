import { existsSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { Exit } from "@r5n/cli-core";
import type { AriConfig } from "../../domain/types";
import { groupState, ownerAlive, processAlive } from "../process-identity";
import { checkedOutIn } from "../run-queue/branch";
import { git } from "../run-queue/git";
import { leaseIds, readLease } from "../run-queue/lease";
import type { Lease } from "../run-queue/lease-schema";
import { resolveLocation } from "../run-queue/location";
import { ownedHere, readRunLock } from "../run-queue/lock";
import { canonical, leasePath, type RunPaths, runPaths } from "../run-queue/paths";
import { type DoctorCheck, pass, warn } from "./result";

export const DEPENDENCY_DIRECTORIES = ["node_modules", ".venv", "vendor"];

type LeaseReading = { id: string; lease: Lease | null };

const LOCK = "run lock";
const LEASES = "run leases";
const WORKTREES = "run worktrees";
const GROUPS = "run agent groups";
const BRANCH = "run branch";
const SETUP = "run setup";
const LIVE_GROUP_STATES = ["ours", "members"];

export async function runStateChecks(root: string, config: AriConfig): Promise<DoctorCheck[]> {
  const paths = await runPaths(root);
  if (!existsSync(paths.run)) return [];
  const leases = readLeases(paths);
  return [
    lockCheck(paths),
    leasesCheck(paths, leases),
    worktreesCheck(paths, config, leases),
    groupsCheck(leases),
    await branchCheck(root, config),
    await setupCheck(root, config),
  ];
}

function lockCheck(paths: RunPaths): DoctorCheck {
  const hint = `The next 'ari run --all' takes it over; delete ${paths.lock} if no ari run is running`;
  const lock = (() => {
    try {
      return { value: readRunLock(paths) };
    } catch (error) {
      if (error instanceof Exit) return null;
      throw error;
    }
  })();
  if (lock === null) return warn(LOCK, `${paths.lock} cannot be read`, hint);
  const current = lock.value;
  if (current === null) return pass(LOCK, "no run holds the run lock");
  if (!ownedHere(current)) {
    return warn(
      LOCK,
      `${paths.lock} names run ${current.run} on host ${current.host}`,
      `If no ari run is running on ${current.host}, delete ${paths.lock}`,
    );
  }
  if (!ownerAlive({ pid: current.pid, start: current.start })) {
    return warn(LOCK, `${paths.lock} names run ${current.run}, whose process ${current.pid} is gone`, hint);
  }
  return pass(LOCK, `run ${current.run} (pid ${current.pid}) holds the run lock`);
}

function leasesCheck(paths: RunPaths, leases: readonly LeaseReading[]): DoctorCheck {
  const unreadable = leases.filter((reading) => reading.lease === null).map((reading) => leasePath(paths, reading.id));
  const gone = leases.flatMap(({ lease }) => (lease !== null && !existsSync(lease.worktree) ? [lease] : []));
  if (unreadable.length === 0 && gone.length === 0) return pass(LEASES, `${leases.length} lease(s) are readable`);
  const problems = [
    ...unreadable.map((path) => `${path} cannot be read`),
    ...gone.map((lease) => `the lease of ${lease.task} names ${lease.worktree}, which does not exist`),
  ];
  return warn(
    LEASES,
    problems.join("; "),
    "The next 'ari run --all' removes the registration and the lease of a worktree that is gone, but keeps both while the directory that held it is missing or its administrative directory holds submodule repositories; delete an unreadable lease if no ari run is running",
  );
}

function worktreesCheck(paths: RunPaths, config: AriConfig, leases: readonly LeaseReading[]): DoctorCheck {
  const location = resolveLocation(paths, config.run.worktrees);
  if (!existsSync(location.path)) return pass(WORKTREES, `${location.path} does not exist`);
  const named = new Set(leases.flatMap(({ lease }) => (lease === null ? [] : [canonical(lease.worktree)])));
  const stray = readdirSync(location.path, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(location.path, entry.name))
    .filter((path) => !named.has(canonical(path)));
  const [first] = stray;
  if (first === undefined) return pass(WORKTREES, `every directory under ${location.path} has a lease`);
  return warn(
    WORKTREES,
    `no run lease names ${stray.join(", ")}`,
    `Check it with 'git -C ${first} status', then remove it with 'git worktree remove ${first}' if it holds nothing you need`,
  );
}

function groupsCheck(leases: readonly LeaseReading[]): DoctorCheck {
  const outlived = leases.flatMap(({ lease }) => {
    if (lease === null || lease.agent === null) return [];
    if (ownerAlive({ pid: lease.pid, start: lease.start })) return [];
    const state = groupState(lease.agent);
    if (!LIVE_GROUP_STATES.includes(state)) return [];
    return [{ agent: lease.agent, leader: state === "ours" && processAlive(lease.agent.pid), task: lease.task }];
  });
  const [first] = outlived;
  if (first === undefined) return pass(GROUPS, "no agent group outlived its run");
  const hint = first.leader
    ? "The next 'ari run --all' stops it"
    : `List it with 'pgrep -g ${first.agent.pgid} -l' and stop it with 'kill -TERM -- -${first.agent.pgid}' once you know it is ari's`;
  return warn(
    GROUPS,
    outlived.map(({ agent, task }) => `the agent group ${agent.pgid} of ${task} outlived its run`).join("; "),
    hint,
  );
}

async function branchCheck(root: string, config: AriConfig): Promise<DoctorCheck> {
  const { branch } = config.run;
  const holder = await checkedOutIn(root, branch);
  if (holder === null) return pass(BRANCH, `${branch} is not checked out`);
  return warn(
    BRANCH,
    `${branch} is checked out in ${holder}`,
    `Check out another branch in ${holder}; 'ari run --all' refuses while it is checked out there`,
  );
}

async function setupCheck(root: string, config: AriConfig): Promise<DoctorCheck> {
  if (config.run.setup.length > 0) return pass(SETUP, "run.setup installs dependencies in task worktrees");
  const listed = await git(root, ["ls-files", "--others", "--directory", "-z"]);
  const found = listed.stdout
    .split("\0")
    .map((entry) => basename(entry.replace(/\/$/, "")))
    .find((name) => DEPENDENCY_DIRECTORIES.includes(name));
  if (found === undefined) return pass(SETUP, "no dependency directory that task worktrees would miss");
  return warn(
    SETUP,
    `run.setup is empty, and ${found} is not in git`,
    `Task worktrees start without ${found}; add its install command to run.setup in .ari/config.json, for example ["bun", "install", "--frozen-lockfile"]`,
  );
}

function readLeases(paths: RunPaths): LeaseReading[] {
  return leaseIds(paths).map((id) => {
    try {
      return { id, lease: readLease(paths, id) };
    } catch (error) {
      if (error instanceof Exit) return { id, lease: null };
      throw error;
    }
  });
}
