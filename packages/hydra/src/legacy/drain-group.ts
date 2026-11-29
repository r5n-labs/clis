import { Exit } from "@r5n/cli-core";
import {
  closedGroupProblem,
  createClosedRunnerGroup,
  findRunnerGroup,
  type GitHubConnection,
  type GitHubRunner,
  listGroupRunners,
  type RunnerGroup,
  runnerGroupRepositoryCount,
} from "../github";
import type { GitHubTarget } from "../providers/github-url";
import { guarded } from "../reconcile/fleet";
import type { LegacyRunner, LegacyScope } from "./inventory";

export const DEFAULT_DRAIN_GROUP = "hydra-drain";

export type OrgTarget = Extract<GitHubTarget, { kind: "org" }>;

export type DrainGroup = { group: RunnerGroup; members: Map<number, GitHubRunner> };

const HINT = "Nothing was changed; retry once GitHub answers";
const CLOSED_HINT = "Drained runners move only into a group no repository can use; name another one with --group";

export async function readDrainGroup(
  github: GitHubConnection,
  target: OrgTarget,
  name: string,
): Promise<DrainGroup | undefined> {
  return guarded(github, target, HINT, async () => {
    const group = await findRunnerGroup(github.client, target.org, name);
    if (!group) return undefined;
    await assertClosed(github, target, group);
    const members = await listGroupRunners(github.client, target.org, group);
    return { group, members: new Map(members.map((runner) => [runner.id, runner])) };
  });
}

export async function openDrainGroup(github: GitHubConnection, target: OrgTarget, name: string): Promise<DrainGroup> {
  const existing = await readDrainGroup(github, target, name);
  if (existing) return existing;
  return guarded(github, target, HINT, async () => {
    const group = await createClosedRunnerGroup(github.client, target.org, name);
    await assertClosed(github, target, group);
    return { group, members: new Map() };
  });
}

async function assertClosed(github: GitHubConnection, target: OrgTarget, group: RunnerGroup): Promise<void> {
  const problem = closedGroupProblem(group, await runnerGroupRepositoryCount(github.client, target.org, group));
  if (problem) throw new Exit(`The runner group ${group.name} of ${target.org} is not closed: ${problem}`, CLOSED_HINT);
}

export function orgTarget(target: GitHubTarget): OrgTarget | undefined {
  return target.kind === "org" ? target : undefined;
}

export async function readDrainGroups(
  github: GitHubConnection,
  scopes: readonly LegacyScope[],
  name: string,
): Promise<Map<string, DrainGroup>> {
  const groups = new Map<string, DrainGroup>();
  for (const scope of scopes) {
    const target = orgTarget(scope.target);
    const group = target ? await readDrainGroup(github, target, name) : undefined;
    if (group) groups.set(scope.key, group);
  }
  return groups;
}

export function isDrained(groups: ReadonlyMap<string, DrainGroup>, runner: LegacyRunner): boolean {
  return runner.github !== undefined && runner.scope !== undefined
    ? (groups.get(runner.scope.key)?.members.has(runner.github.id) ?? false)
    : false;
}
