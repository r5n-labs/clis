import { detectRemoteInfo, type Provider, type RemoteInfo, remoteHost } from "../providers";
import type { ProviderConfig } from "../types";

const COMMIT_PATH: Record<Provider, string> = { bitbucket: "commits", github: "commit", gitlab: "-/commit" };

type RemoteInfoWithCommitUrl = RemoteInfo & { commitUrl: (hash: string) => string };

export function createCommitUrl(info: RemoteInfo): (hash: string) => string {
  const baseUrl = `https://${remoteHost(info)}/${info.owner}/${info.repo}`;
  const commitPath = COMMIT_PATH[info.provider];
  return (hash: string) => `${baseUrl}/${commitPath}/${hash}`;
}

export class GitRemoteParser {
  private cached: RemoteInfoWithCommitUrl | null | undefined = undefined;

  constructor(private readonly settings?: ProviderConfig) {}

  async getRemoteInfo(): Promise<RemoteInfoWithCommitUrl | null> {
    if (this.cached !== undefined) return this.cached;

    const info = await detectRemoteInfo(this.settings);
    this.cached = info ? { ...info, commitUrl: createCommitUrl(info) } : null;
    return this.cached;
  }
}
