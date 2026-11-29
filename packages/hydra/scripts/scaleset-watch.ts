import { boolean, fail, nullable, number, object, optional, string } from "banditypes";
import { createGitHubClient, DEFAULT_API_URL, GitHubApiError, type GitHubClient } from "../src/github/client";
import { SCALESET_UPSTREAM } from "../src/github/scaleset/upstream";

type Upstream = { repository: string; tag: string };

type Version = readonly [number, number, number];

type StableRelease = { tag: string; version: Version };

type WatchOutcome =
  | { _tag: "Current" }
  | { _tag: "Known"; issue: number; latest: string }
  | { _tag: "Reported"; issue: number; latest: string; url: string };

const LABEL = { color: "ededed", description: "A newer release of a ported upstream client", name: "upstream" };
const UPSTREAM_WEB_URL = "https://github.com";
const PORT_DIRECTORY = "packages/hydra/src/github/scaleset";
const FAKE_SERVICE = "packages/hydra/tests/helpers/fake-scaleset.ts";
const PIN_FILES = "`packages/hydra/src/github/scaleset/upstream.ts` and `packages/hydra/THIRD_PARTY_NOTICES.md`";
const UPSTREAM_FILES = "`client.go`, `session_client.go` and `listener/listener.go`";
const STABLE_TAG = /^v?(\d+)\.(\d+)\.(\d+)$/;
const REPOSITORY_PARTS = 2;
const REPOSITORY_PART = /^[A-Za-z0-9_.-]+$/;
const DOTS_ONLY = /^\.+$/;
const TRAILING_SLASHES = /\/+$/;
const HTTP_NOT_FOUND = 404;
const EXIT_SUCCESS = 0;
const EXIT_FAILURE = 1;

const flag = boolean()
  .or(optional())
  .or(nullable())
  .map((value) => value ?? false);
const issueNumber = number().map((value) => (Number.isSafeInteger(value) && value > 0 ? value : fail()));
const releaseSchema = object({ draft: flag, prerelease: flag, tag_name: string() });
const issueSchema = object({ number: issueNumber, title: string() });
const createdIssueSchema = object({ html_url: string(), number: issueNumber });
const labelSchema = object({ name: string() });

function parseVersion(tag: string): Version | undefined {
  const [, major, minor, patch] = STABLE_TAG.exec(tag) ?? [];
  const version = [Number(major), Number(minor), Number(patch)] as const;
  return version.every((part) => Number.isSafeInteger(part)) ? version : undefined;
}

function compareVersions(left: Version, right: Version): number {
  return left[0] - right[0] || left[1] - right[1] || left[2] - right[2];
}

function repositoryPath(repository: string): string | undefined {
  const parts = repository.split("/");
  const valid =
    parts.length === REPOSITORY_PARTS && parts.every((part) => REPOSITORY_PART.test(part) && !DOTS_ONLY.test(part));
  return valid ? `/repos/${parts.join("/")}` : undefined;
}

function issueTitle(upstream: Upstream, tag: string): string {
  return `Review ${upstream.repository} ${tag} for the scale set client port`;
}

function issueBody(upstream: Upstream, newer: StableRelease[], latest: string): string {
  const web = `${UPSTREAM_WEB_URL}/${upstream.repository}`;
  return [
    `${upstream.repository} published ${latest}. Hydra's runner scale set client in \`${PORT_DIRECTORY}\` is a port of ${upstream.tag}.`,
    "",
    `Stable releases newer than ${upstream.tag}:`,
    "",
    ...newer.map(({ tag }) => `- [${tag}](${web}/releases/tag/${tag})`),
    "",
    "Before moving the pin:",
    "",
    `1. Read ${web}/compare/${upstream.tag}...${latest}, above all ${UPSTREAM_FILES}.`,
    `2. Port the protocol changes to the client and to the fake scale set service in \`${FAKE_SERVICE}\`.`,
    `3. Move the tag in ${PIN_FILES} together.`,
    "",
    "Opened by the scheduled scale set client watch.",
  ].join("\n");
}

async function ensureLabel(client: GitHubClient, repository: string, path: string): Promise<void> {
  try {
    await client.request({
      operation: `Read the ${LABEL.name} label of ${repository}`,
      path: `${path}/labels/${LABEL.name}`,
      schema: labelSchema,
    });
    return;
  } catch (error) {
    if (!(error instanceof GitHubApiError && error.status === HTTP_NOT_FOUND)) throw error;
  }
  await client.request({
    body: LABEL,
    method: "POST",
    operation: `Create the ${LABEL.name} label in ${repository}`,
    path: `${path}/labels`,
    schema: labelSchema,
  });
}

async function watch(client: GitHubClient, upstream: Upstream, repository: string): Promise<WatchOutcome> {
  const pinned = parseVersion(upstream.tag);
  const upstreamPath = repositoryPath(upstream.repository);
  const path = repositoryPath(repository);
  if (!pinned || !upstreamPath)
    throw new Error(`The pinned upstream ${upstream.repository} ${upstream.tag} is invalid`);
  if (!path) throw new Error(`GITHUB_REPOSITORY must be <owner>/<name>, got ${JSON.stringify(repository)}`);

  const releases = await client.paginate({
    item: releaseSchema,
    operation: `List the releases of ${upstream.repository}`,
    path: `${upstreamPath}/releases`,
  });
  const newer = releases
    .filter((release) => !release.draft && !release.prerelease)
    .flatMap(({ tag_name }): StableRelease[] => {
      const version = parseVersion(tag_name);
      return version && compareVersions(version, pinned) > 0 ? [{ tag: tag_name, version }] : [];
    })
    .sort((left, right) => compareVersions(right.version, left.version));
  const latest = newer[0]?.tag;
  if (!latest) return { _tag: "Current" };

  const title = issueTitle(upstream, latest);
  const issues = await client.paginate({
    item: issueSchema,
    operation: `List the ${LABEL.name} issues of ${repository}`,
    path: `${path}/issues?labels=${LABEL.name}&state=all`,
  });
  const known = issues.find((issue) => issue.title === title);
  if (known) return { _tag: "Known", issue: known.number, latest };

  await ensureLabel(client, repository, path);
  const created = await client.request({
    body: { body: issueBody(upstream, newer, latest), labels: [LABEL.name], title },
    method: "POST",
    operation: `Open an issue in ${repository}`,
    path: `${path}/issues`,
    schema: createdIssueSchema,
  });
  return { _tag: "Reported", issue: created.number, latest, url: created.html_url };
}

function describe(outcome: WatchOutcome, upstream: Upstream): string {
  const pinned = `${upstream.repository} ${upstream.tag}`;
  switch (outcome._tag) {
    case "Current":
      return `No stable release is newer than the pinned ${pinned}.`;
    case "Known":
      return `${outcome.latest} is newer than the pinned ${pinned}; issue #${outcome.issue} already tracks it.`;
    case "Reported":
      return `${outcome.latest} is newer than the pinned ${pinned}; opened issue #${outcome.issue}: ${outcome.url}`;
  }
}

async function main(env: Record<string, string | undefined>): Promise<number> {
  const token = env.GITHUB_TOKEN;
  if (!token) {
    console.error("GITHUB_TOKEN is not set");
    return EXIT_FAILURE;
  }
  const apiUrl = (env.GITHUB_API_URL || DEFAULT_API_URL).replace(TRAILING_SLASHES, "");
  const client = createGitHubClient({ apiUrl, auth: { token: async () => token } });
  try {
    const outcome = await watch(client, SCALESET_UPSTREAM, env.GITHUB_REPOSITORY ?? "");
    console.log(describe(outcome, SCALESET_UPSTREAM));
    return EXIT_SUCCESS;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return EXIT_FAILURE;
  }
}

process.exitCode = await main(process.env);
