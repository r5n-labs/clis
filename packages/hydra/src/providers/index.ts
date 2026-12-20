import type { ConfigManager } from "@r5n/cli-core";
import { githubConnection } from "../github";
import { homeOf, statePaths } from "../home";
import type { HydraConfig, Profile } from "../types";
import { GitHubRunnerProvider } from "./GitHubRunnerProvider";
import type { RunnerProvider } from "./types";

export type { CleanupReport } from "./cleanup";
export { isAutoCleanupDue, performCleanup, resolveCleanupConfig, totalFreedBytes } from "./cleanup";
export type { HostLookup } from "./dns-diagnostics";
export { hostLookupAvailable, listDnsServers, lookupHost, lookupHosts } from "./dns-diagnostics";
export { parseGitHubUrl } from "./github-url";
export type { JobHookState } from "./job-hooks";
export { inspectJobHooks, newProfileJobHooks, resolveJobHooks } from "./job-hooks";
export { formatFileSize, pickLogFile, tailLines } from "./log-files";
export { RUNNER_FILE, readRunnerRegistration } from "./runner-file";
export type { StartOptions, StartResult, StopResult } from "./runner-process";
export type { RunnerInfo, RunnerLogFile, RunnerStatus } from "./types";
export { UNKNOWN_RUNNER_NAME } from "./types";

export function createProvider(profile: Profile, config: ConfigManager<HydraConfig>): RunnerProvider {
  switch (profile.provider) {
    case "github":
      return new GitHubRunnerProvider(profile, statePaths(homeOf(config)).shared, githubConnection(config));
    default:
      throw new Error(`Runner provider "${profile.provider}" is not yet implemented`);
  }
}
