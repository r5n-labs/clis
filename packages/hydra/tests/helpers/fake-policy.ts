import { type FakeGitHub, fakeGitHub } from "./fake-github";

export type FakePrivateFork = {
  require_approval_for_fork_pr_workflows: boolean;
  run_workflows_from_fork_pull_requests: boolean;
  send_secrets_and_variables: boolean;
  send_write_tokens_to_workflows: boolean;
};

export type FakeRunner = { id: number; name: string };

export type FakeGroup = {
  allows_public_repositories: boolean;
  default: boolean;
  id: number;
  name: string;
  repositories: { full_name: string; id: number }[];
  restricted_to_workflows: boolean;
  runners: FakeRunner[];
  selected_workflows: string[];
  visibility: string;
};

export type FakeRepository = {
  approval: string;
  privateFork: FakePrivateFork;
  runners: FakeRunner[];
  visibility: "private" | "public";
};

export type FakePolicyState = {
  approval: string;
  failures: number;
  groups: FakeGroup[];
  privateFork: FakePrivateFork;
  repositories: Record<string, FakeRepository>;
};

export type FakePolicyGitHub = FakeGitHub & { state: FakePolicyState };

export const ORG = "acme";

const CLOSED_FORKS: FakePrivateFork = {
  require_approval_for_fork_pr_workflows: true,
  run_workflows_from_fork_pull_requests: false,
  send_secrets_and_variables: false,
  send_write_tokens_to_workflows: false,
};
const FORBIDDEN = 403;
const NOT_FOUND = 404;
const RUNNER_GROUP = /^\/orgs\/acme\/actions\/runner-groups\/(\d+)\/(repositories|runners)$/;
const REPOSITORY = /^\/repos\/acme\/([\w.-]+)(\/actions\/permissions\/fork-pr-[\w-]+|\/actions\/runners)?$/;

export function closedForks(): FakePrivateFork {
  return { ...CLOSED_FORKS };
}

export function fakeGroup(overrides: Partial<FakeGroup> & Pick<FakeGroup, "id" | "name">): FakeGroup {
  return {
    allows_public_repositories: false,
    default: false,
    repositories: [],
    restricted_to_workflows: false,
    runners: [],
    selected_workflows: [],
    visibility: "selected",
    ...overrides,
  };
}

export function fakePolicyGitHub(state: Partial<FakePolicyState> = {}): FakePolicyGitHub {
  const full: FakePolicyState = {
    approval: "all_external_contributors",
    failures: 0,
    groups: [],
    privateFork: closedForks(),
    repositories: {},
    ...state,
  };
  const fake = fakeGitHub((_request, url) => {
    if (full.failures > 0) {
      full.failures--;
      return Response.json({ message: "Resource not accessible by integration" }, { status: FORBIDDEN });
    }
    return route(full, url.pathname);
  });
  return { ...fake, state: full };
}

function route(state: FakePolicyState, path: string): Response | undefined {
  if (path === `/orgs/${ORG}/actions/permissions/fork-pr-workflows-private-repos`) {
    return Response.json(state.privateFork);
  }
  if (path === `/orgs/${ORG}/actions/permissions/fork-pr-contributor-approval`) {
    return Response.json({ approval_policy: state.approval });
  }
  if (path === `/orgs/${ORG}/actions/runner-groups`) {
    const groups = state.groups.map(({ repositories: _repositories, runners: _runners, ...group }) => group);
    return Response.json({ runner_groups: groups, total_count: groups.length });
  }
  const groupMatch = path.match(RUNNER_GROUP);
  if (groupMatch) {
    const group = state.groups.find((candidate) => candidate.id === Number(groupMatch[1]));
    if (!group) return undefined;
    return groupMatch[2] === "repositories"
      ? Response.json({ repositories: group.repositories, total_count: group.repositories.length })
      : Response.json({ runners: group.runners.map(runnerJson), total_count: group.runners.length });
  }
  const repositoryMatch = path.match(REPOSITORY);
  const repository = repositoryMatch ? state.repositories[repositoryMatch[1] as string] : undefined;
  if (!repositoryMatch || !repository) return undefined;
  const rest = repositoryMatch[2];
  if (rest === undefined) {
    return Response.json({ private: repository.visibility !== "public", visibility: repository.visibility });
  }
  if (rest === "/actions/runners") {
    return Response.json({ runners: repository.runners.map(runnerJson), total_count: repository.runners.length });
  }
  if (rest.endsWith("fork-pr-contributor-approval")) return Response.json({ approval_policy: repository.approval });
  if (repository.visibility === "public") return Response.json({ message: "Not Found" }, { status: NOT_FOUND });
  return Response.json(repository.privateFork);
}

function runnerJson(runner: FakeRunner) {
  return { ...runner, busy: false, labels: [], os: "Linux", status: "online" };
}
