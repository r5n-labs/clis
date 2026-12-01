import { Exit } from "@r5n/cli-core";
import type { ProviderConfig } from "../types";
import { BitbucketProvider } from "./BitbucketProvider";
import { GitHubProvider } from "./GitHubProvider";
import { GitLabProvider } from "./GitLabProvider";
import { type Provider, type PrUrlInfo, PUBLIC_HOSTS, type RemoteInfo, remoteHost } from "./GitProvider";

export { BitbucketProvider } from "./BitbucketProvider";
export { GitHubProvider } from "./GitHubProvider";
export { GitLabProvider } from "./GitLabProvider";
export {
  GitProvider,
  type GitRelease,
  type MergeMethod,
  PROVIDER_REQUEST_FAILED,
  type Provider,
  type PrUrlInfo,
  PUBLIC_HOSTS,
  type PullRequest,
  type RemoteInfo,
  remoteHost,
} from "./GitProvider";

export const PROVIDER_NOT_DETECTED = "ProviderNotDetected";

const PR_PATH_PATTERNS: Record<Provider, RegExp> = {
  github: /^\/([^/]+)\/([^/]+)\/pull\/([1-9]\d*)(?:\/|$)/,
  gitlab: /^\/(.+)\/([^/]+)\/-\/merge_requests\/([1-9]\d*)(?:\/|$)/,
  bitbucket: /^\/([^/]+)\/([^/]+)\/pull-requests\/([1-9]\d*)(?:\/|$)/,
};

const WEB_PROTOCOLS: ReadonlySet<string> = new Set(["http:", "https:"]);
const URL_SCHEME_SEPARATOR = "://";
const SCP_REMOTE_PATTERN = /^(?:[^@/\s]+@)?([^:/\s]+):(.+)$/;
const PROVIDER_HINT =
  'Set "provider": { "type": "github" or "gitlab", "host": "<web host>" } in .sisyphus/config.json for GitHub Enterprise, self-managed GitLab or an SSH host alias';

type RemoteLocation = { hostname: string; webHost: string; path: string };

export async function createGitProvider(remoteInfo?: RemoteInfo, settings?: ProviderConfig) {
  const info = remoteInfo ? withProviderSettings(remoteInfo, settings) : await requireRemoteInfo(settings);
  const provider = createProvider(info);
  await provider.ensureAvailable();
  return provider;
}

function createProvider(info: RemoteInfo) {
  switch (info.provider) {
    case "github":
      return new GitHubProvider(info);
    case "gitlab":
      return new GitLabProvider(info);
    case "bitbucket":
      return new BitbucketProvider(info);
    default:
      throw new Exit(`Unsupported provider: ${info.provider}`);
  }
}

export function withProviderSettings(info: RemoteInfo, settings?: ProviderConfig): RemoteInfo {
  if (settings?.type !== info.provider) return info;
  const host = info.host ?? settings.host;
  const apiUrl = info.apiUrl ?? settings.apiUrl;
  return { ...info, ...(host ? { host } : {}), ...(apiUrl ? { apiUrl } : {}) };
}

export async function detectRemoteInfo(settings?: ProviderConfig): Promise<RemoteInfo | null> {
  const url = await getRemoteUrl();
  return url ? parseRemoteUrl(url, settings) : null;
}

async function requireRemoteInfo(settings?: ProviderConfig): Promise<RemoteInfo> {
  const url = await getRemoteUrl();
  if (!url) {
    throw new Exit("Could not detect git provider", "Make sure you have a git remote configured (origin)", 1, {
      tag: PROVIDER_NOT_DETECTED,
    });
  }

  const info = parseRemoteUrl(url, settings);
  if (info) return info;

  const host = parseRemoteLocation(url)?.hostname;
  throw new Exit(
    host ? `Could not detect the git provider for origin host ${host}` : "Could not parse the origin remote URL",
    PROVIDER_HINT,
    1,
    { tag: PROVIDER_NOT_DETECTED },
  );
}

export async function detectProvider(settings?: ProviderConfig): Promise<Provider> {
  return (await requireRemoteInfo(settings)).provider;
}

export async function getRemoteUrl(): Promise<string | null> {
  try {
    const result = await Bun.$`git remote get-url origin`.quiet();
    return result.stdout.toString().trim() || null;
  } catch {
    return null;
  }
}

export function parseRemoteUrl(url: string, settings?: ProviderConfig): RemoteInfo | null {
  const location = parseRemoteLocation(url);
  if (!location) return null;
  const provider = settings?.type ?? providerFromHostname(location.hostname) ?? providerFromCiServer(location.hostname);
  if (!provider) return null;

  const segments = location.path
    .replace(/^\/+|\/+$/g, "")
    .replace(/\.git$/, "")
    .split("/")
    .filter(Boolean);
  const repo = segments.pop();
  if (!repo || segments.length === 0) return null;
  if (provider !== "gitlab" && segments.length !== 1) return null;

  const apiUrl = settings?.apiUrl;
  return {
    host: settings?.host ?? location.webHost,
    owner: segments.join("/"),
    provider,
    repo,
    ...(apiUrl ? { apiUrl } : {}),
  };
}

function parseRemoteLocation(url: string): RemoteLocation | null {
  if (url.includes(URL_SCHEME_SEPARATOR)) {
    const parsed = URL.parse(url);
    if (!parsed?.hostname) return null;
    const hostname = parsed.hostname.toLowerCase();
    const webHost = WEB_PROTOCOLS.has(parsed.protocol) ? parsed.host.toLowerCase() : hostname;
    return { hostname, path: parsed.pathname, webHost };
  }

  const match = url.match(SCP_REMOTE_PATTERN);
  const hostname = match?.[1]?.toLowerCase();
  const path = match?.[2];
  return hostname && path ? { hostname, path, webHost: hostname } : null;
}

function providerFromHostname(hostname: string): Provider | null {
  if (hostname === PUBLIC_HOSTS.github) return "github";
  if (hostname === PUBLIC_HOSTS.gitlab) return "gitlab";
  if (hostname === PUBLIC_HOSTS.bitbucket) return "bitbucket";
  return null;
}

function providerFromCiServer(hostname: string): Provider | null {
  if (process.env.CI_SERVER_HOST?.toLowerCase() === hostname) return "gitlab";
  const githubServer = process.env.GITHUB_SERVER_URL ? URL.parse(process.env.GITHUB_SERVER_URL) : null;
  return githubServer?.hostname.toLowerCase() === hostname ? "github" : null;
}

export function parsePrUrl(url: string, remote?: RemoteInfo): PrUrlInfo | null {
  const parsed = URL.parse(url);
  if (!parsed || !WEB_PROTOCOLS.has(parsed.protocol)) return null;
  const host = parsed.host.toLowerCase();
  const provider =
    remote && host === remoteHost(remote) ? remote.provider : providerFromHostname(parsed.hostname.toLowerCase());
  if (!provider) return null;

  const [, owner, repo, id] = parsed.pathname.match(PR_PATH_PATTERNS[provider]) ?? [];
  const number = Number(id);
  if (!owner || !repo || !Number.isSafeInteger(number)) return null;
  return { host, number, owner, provider, repo };
}
