import { existsSync } from "node:fs";
import {
  cp,
  link,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  readlink,
  rename,
  rm,
  stat,
  symlink,
  unlink,
} from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import { attemptAsync, Exit, hasErrorCode } from "@r5n/cli-core";
import { object, string } from "banditypes";
import {
  APP_CREDENTIALS_HINT,
  type CredentialsKind,
  GitHubApiError,
  type GitHubConnection,
  type GitHubRequest,
  getRunner,
  listRunners,
  runnerPermissionHint,
  tokenSchema,
} from "../github";
import type { JobHooksConfig, Profile, RunnerEntry } from "../types";
import type { GitHubTarget } from "./github-url";
import { describeGitHubTarget, parseGitHubUrl } from "./github-url";
import type { JobHookSync } from "./job-hooks";
import { resolveJobHooks, writeJobHooks } from "./job-hooks";
import { DIAG_DIR, discoverLogFiles } from "./log-files";
import { processSnapshot } from "./processes";
import { RUNNER_FILE, readRunnerRegistration } from "./runner-file";
import {
  notProvisioned,
  provisioningProblem,
  runnerBusy,
  runningPid,
  type StartOptions,
  type StartResult,
  type StopResult,
  startRunnerProcess,
  stopRunnerProcess,
} from "./runner-process";
import { parseExternalsVersion } from "./runner-version";
import { outputTail } from "./subprocess";
import type { CreateOptions, DownloadResult, RunnerInfo, RunnerLogFile, RunnerProvider } from "./types";

const RUNNER_REPO = "actions/runner";
const PLATFORM_MAP = { linux: "linux-x64", osx: "osx-arm64" } as const;
const HARDLINK_DIRS = ["bin"];
const SYMLINK_DIRS = ["externals"];
const DOWNLOAD_LOCK_TIMEOUT_MS = 5_000;
const DOWNLOAD_LOCK_POLL_MS = 50;
const RUNNER_TOKEN_ENV = "ACTIONS_RUNNER_INPUT_TOKEN";
const VERSION_PATTERN = /^\d+\.\d+\.\d+$/;
const VERSION_PREFIX = /^v/;

type RunnerTokenAction = "registration-token" | "remove-token";

const runnerTokenSchema = object({ token: tokenSchema });
const releaseSchema = object({ tag_name: string() });

const CREDENTIAL_HINTS: Record<CredentialsKind, string> = {
  app: APP_CREDENTIALS_HINT,
  gh: "Check the gh login with gh auth status",
};

const TOKEN_OPERATIONS: Record<RunnerTokenAction, string> = {
  "registration-token": "Mint a runner registration token",
  "remove-token": "Mint a runner removal token",
};

export class GitHubRunnerProvider implements RunnerProvider {
  private sharedPath: string | null = null;

  constructor(
    private profile: Profile,
    private sharedDir: string,
    private github: GitHubConnection,
  ) {}

  async download(): Promise<DownloadResult> {
    const platform = PLATFORM_MAP[this.profile.os];
    const version = await this.getLatestVersion();
    const versionDir = join(this.sharedDir, "github", version);

    if (await this.isCompleteDownload(versionDir)) {
      this.sharedPath = versionDir;
      return { path: versionDir, version };
    }

    const providerDir = join(this.sharedDir, "github");
    await mkdir(providerDir, { recursive: true });
    const stagingDir = await mkdtemp(join(this.sharedDir, `.github-${version}-`));

    const tarball = `actions-runner-${platform}-${version}.tar.gz`;
    const tarballPath = join(stagingDir, tarball);
    const downloadUrl = `https://github.com/${RUNNER_REPO}/releases/download/v${version}/${tarball}`;

    try {
      await subprocess(
        Bun.$`curl --fail --silent --show-error --location -o ${tarballPath} ${downloadUrl}`.quiet().nothrow(),
        `Download actions/runner v${version} from ${downloadUrl}`,
        "RunnerDownloadFailed",
      );
      await subprocess(
        Bun.$`tar xzf ${tarballPath} -C ${stagingDir}`.quiet().nothrow(),
        `Unpack ${tarball}`,
        "RunnerDownloadFailed",
      );
      await unlink(tarballPath);
      if (!(await this.isCompleteDownload(stagingDir))) {
        throw new Exit(`Runner v${version} archive is incomplete`);
      }
      await this.publishDownload(stagingDir, versionDir, version);
    } finally {
      await rm(stagingDir, { force: true, recursive: true });
    }

    this.sharedPath = versionDir;
    return { path: versionDir, version };
  }

  async create(ids: string[], options: CreateOptions = {}): Promise<RunnerInfo[]> {
    const hooks = resolveJobHooks(this.profile.jobHooks);
    const shared = await this.ensureDownloaded();
    const runners: RunnerInfo[] = [];

    for (const id of ids) {
      const runnerDir = this.runnerDirectory(id);
      await this.claimRunnerDir(runnerDir);
      try {
        options.onDirectoryCreated?.(runnerDir);
        await this.setupRunnerDir(shared, runnerDir);
        await this.registerRunner(runnerDir, id, hooks);
      } catch (error) {
        if (!existsSync(join(runnerDir, RUNNER_FILE))) {
          await rm(runnerDir, { force: true, recursive: true });
          options.onDirectoryRemoved?.(runnerDir);
        }
        throw error;
      }
      runners.push({ directory: runnerDir, id, name: id, status: "registered" });
    }

    return runners;
  }

  async remove(entries: readonly RunnerEntry[]): Promise<void> {
    for (const entry of entries) {
      const runnerDir = this.runnerDirectory(entry.id);
      if (!existsSync(join(runnerDir, RUNNER_FILE))) {
        await this.refuseListedRegistration(entry);
        await this.stop([entry.id]);
        continue;
      }

      const token = await this.fetchRemovalToken(runnerDir);
      await this.stop([entry.id]);
      const result = await Bun.$`bash ./config.sh remove`.cwd(runnerDir).env(runnerTokenEnv(token)).quiet().nothrow();
      if (result.exitCode !== 0) {
        throw new Exit(
          `Failed to deregister runner ${entry.id}`,
          outputTail(result, [token]) ?? "Runner files have been preserved; retry removal",
          undefined,
          { tag: "RunnerDeregistrationFailed" },
        );
      }
    }
  }

  async start(ids: string[], options: StartOptions = {}): Promise<StartResult[]> {
    const { wanted = () => true } = options;
    const results: StartResult[] = [];
    for (const id of ids) results.push(await startRunnerProcess(id, this.runnerDirectory(id), () => wanted(id)));
    return results;
  }

  async stop(ids: string[]): Promise<StopResult[]> {
    const results: StopResult[] = [];
    for (const id of ids) results.push(await stopRunnerProcess(id, this.runnerDirectory(id)));
    return results;
  }

  async busy(id: string): Promise<boolean> {
    return runnerBusy(this.runnerDirectory(id), await processSnapshot());
  }

  registered(id: string): boolean {
    return existsSync(join(this.runnerDirectory(id), RUNNER_FILE));
  }

  async list(): Promise<RunnerInfo[]> {
    const runnersDir = this.profile.directory;
    if (!existsSync(runnersDir)) return [];

    const entries = await readdir(runnersDir, { withFileTypes: true });
    const processes = await processSnapshot();
    const runners: RunnerInfo[] = [];

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const runnerDir = join(runnersDir, entry.name);
      runners.push(await this.getRunnerStatus(runnerDir, entry.name, processes));
    }

    return runners;
  }

  async currentVersion(id: string): Promise<string | null> {
    return this.detectVersion(this.runnerDirectory(id));
  }

  async logFiles(id: string): Promise<RunnerLogFile[]> {
    return discoverLogFiles(join(this.runnerDirectory(id), DIAG_DIR));
  }

  async update(ids: string[]): Promise<void> {
    const hooks = resolveJobHooks(this.profile.jobHooks);
    const sharedPath = await this.ensureDownloaded();

    for (const id of ids) {
      const runnerDir = this.runnerDirectory(id);
      const problem = provisioningProblem(runnerDir);
      if (problem === "missing-directory" || problem === "unregistered") {
        throw notProvisioned(id, runnerDir, problem, "update");
      }
      await this.removeRunnerBinaries(runnerDir);
      await this.setupRunnerDir(sharedPath, runnerDir);
      await writeJobHooks(runnerDir, hooks);
    }
  }

  async configureJobHooks(id: string): Promise<JobHookSync> {
    const hooks = resolveJobHooks(this.profile.jobHooks);
    const runnerDir = this.runnerDirectory(id);
    if (!existsSync(join(runnerDir, RUNNER_FILE))) return { envChanged: false, scriptsChanged: false };
    return writeJobHooks(runnerDir, hooks);
  }

  private async getRunnerStatus(
    runnerDir: string,
    id: string,
    processes: Awaited<ReturnType<typeof processSnapshot>>,
  ): Promise<RunnerInfo> {
    const { agentId, name } = await readRunnerRegistration(runnerDir);
    const pid = await runningPid(runnerDir, processes);
    const registered = existsSync(join(runnerDir, RUNNER_FILE));
    const status: RunnerInfo["status"] = pid !== undefined ? "running" : registered ? "registered" : "unknown";
    const startedAt = pid !== undefined ? await this.readStartTime(runnerDir) : undefined;

    return { agentId, directory: runnerDir, id, name, pid, startedAt, status };
  }

  private runnerDirectory(id: string): string {
    const root = resolve(this.profile.directory);
    const directory = resolve(root, id);
    const inside = relative(root, directory);
    if (inside === "" || inside.startsWith(`..${sep}`) || inside === ".." || inside.includes(sep)) {
      throw new Exit(
        `Runner id ${JSON.stringify(id)} leaves the runners directory ${root}`,
        "Repair config.json",
        undefined,
        { tag: "RunnerIdInvalid" },
      );
    }
    return join(this.profile.directory, id);
  }

  private async refuseListedRegistration(entry: RunnerEntry): Promise<void> {
    const target = parseGitHubUrl(entry.url || this.profile.url);
    const hint = runnerPermissionHint(this.github.credentials.kind, target);
    const { agentId } = entry;
    const name = (entry.name || entry.id).toLowerCase();
    const listed =
      agentId === undefined
        ? (await this.guard(hint, () => listRunners(this.github.client, target))).find(
            (runner) => runner.name.toLowerCase() === name,
          )
        : await this.guard(hint, () => getRunner(this.github.client, target, agentId));
    if (!listed) return;
    throw new Exit(
      `Runner ${entry.id} has no .runner file here, but GitHub still lists it as id ${listed.id}`,
      "Its record is kept; run hydra cleanup --registrations to delete the registration once it is offline, then run hydra remove again",
      undefined,
      { tag: "RunnerStillRegistered" },
    );
  }

  private async guard<T>(hint: string, call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } catch (error) {
      throw error instanceof GitHubApiError ? new Exit(error.message, hint) : error;
    }
  }

  private async ensureDownloaded(): Promise<string> {
    if (this.sharedPath) return this.sharedPath;
    const { path } = await this.download();
    return path;
  }

  private async isCompleteDownload(directory: string): Promise<boolean> {
    try {
      const required = await Promise.all(
        ["bin", "externals", "config.sh", "run.sh"].map((name) => stat(join(directory, name))),
      );
      return required.every((entry, index) =>
        index < HARDLINK_DIRS.length + SYMLINK_DIRS.length ? entry.isDirectory() : entry.isFile(),
      );
    } catch (error) {
      if (hasErrorCode(error, "ENOENT")) return false;
      throw error;
    }
  }

  private async publishDownload(stagingDir: string, versionDir: string, version: string): Promise<void> {
    const lockPath = join(this.sharedDir, `.github-${version}.lock`);
    const deadline = Date.now() + DOWNLOAD_LOCK_TIMEOUT_MS;
    while (true) {
      try {
        await mkdir(lockPath);
        break;
      } catch (error) {
        if (!hasErrorCode(error, "EEXIST")) throw error;
        if (Date.now() >= deadline)
          throw new Exit(
            `Runner download is locked: ${lockPath}`,
            "Retry after other Hydra downloads finish; remove a stale lock only when no download is running",
          );
        await Bun.sleep(DOWNLOAD_LOCK_POLL_MS);
      }
    }
    try {
      if (await this.isCompleteDownload(versionDir)) return;
      await rm(versionDir, { force: true, recursive: true });
      await rename(stagingDir, versionDir);
    } finally {
      await rm(lockPath, { force: true, recursive: true });
    }
  }

  private async claimRunnerDir(runnerDir: string): Promise<void> {
    await mkdir(this.profile.directory, { recursive: true });
    try {
      await mkdir(runnerDir);
    } catch (error) {
      if (!hasErrorCode(error, "EEXIST")) throw error;
      throw new Exit(
        `Runner directory already exists: ${runnerDir}`,
        "Remove or recover this runner before creating it again",
        undefined,
        { tag: "RunnerDirectoryExists", cause: error },
      );
    }
  }

  private async setupRunnerDir(sharedPath: string, runnerDir: string) {
    for (const dir of HARDLINK_DIRS) {
      await this.hardLinkDir(join(sharedPath, dir), join(runnerDir, dir));
    }

    for (const dir of SYMLINK_DIRS) {
      const target = resolve(sharedPath, dir);
      const linkPath = join(runnerDir, dir);
      if (!existsSync(linkPath)) {
        await symlink(target, linkPath);
      }
    }

    for (const pattern of ["*.sh", "*.sh.template"]) {
      const files = await Array.fromAsync(new Bun.Glob(pattern).scan(sharedPath));
      for (const file of files) {
        await cp(join(sharedPath, file), join(runnerDir, file));
      }
    }
  }

  private async registerRunner(runnerDir: string, name: string, hooks: JobHooksConfig) {
    const token = await this.fetchRegistrationToken();
    const configArgs = ["--url", this.profile.url, "--name", name, "--unattended", "--disableupdate"];
    if (this.profile.labels) configArgs.push("--labels", this.profile.labels);
    if (this.profile.runnerGroup) configArgs.push("--runnergroup", this.profile.runnerGroup);

    const result = await Bun.$`bash ./config.sh ${configArgs}`
      .cwd(runnerDir)
      .env(runnerTokenEnv(token))
      .quiet()
      .nothrow();
    if (result.exitCode !== 0) {
      const detail = outputTail(result, [token]);
      throw new Exit(
        `Failed to register runner ${name} with ${this.profile.url}${this.profile.runnerGroup ? ` in runner group ${this.profile.runnerGroup}` : ""}`,
        [detail, "The partial runner directory was removed"].filter(Boolean).join("\n"),
        undefined,
        { tag: "RunnerRegistrationFailed" },
      );
    }
    await writeJobHooks(runnerDir, hooks);
  }

  private async fetchRegistrationToken(): Promise<string> {
    return this.fetchRunnerToken(parseGitHubUrl(this.profile.url), "registration-token");
  }

  private async fetchRemovalToken(runnerDir: string): Promise<string> {
    const content = await readFile(join(runnerDir, ".runner"), "utf-8");
    const config = JSON.parse(this.stripBom(content));
    const url = config.gitHubUrl;
    if (!url) throw new Error("Cannot determine GitHub URL from runner config");

    return this.fetchRunnerToken(parseGitHubUrl(url), "remove-token");
  }

  private async fetchRunnerToken(target: GitHubTarget, action: RunnerTokenAction): Promise<string> {
    const scope = target.kind === "repo" ? `repos/${target.owner}/${target.repo}` : `orgs/${target.org}`;
    const { token } = await this.callGitHub(
      {
        idempotent: true,
        method: "POST",
        operation: `${TOKEN_OPERATIONS[action]} for ${describeGitHubTarget(target)}`,
        path: `/${scope}/actions/runners/${action}`,
        schema: runnerTokenSchema,
      },
      runnerPermissionHint(this.github.credentials.kind, target),
    );
    return token;
  }

  private async getLatestVersion(): Promise<string> {
    const { tag_name: tag } = await this.callGitHub(
      {
        operation: "Read the latest runner release",
        path: `/repos/${RUNNER_REPO}/releases/latest`,
        schema: releaseSchema,
      },
      CREDENTIAL_HINTS[this.github.credentials.kind],
    );
    const version = tag.replace(VERSION_PREFIX, "");
    if (!VERSION_PATTERN.test(version)) throw new Exit(`The latest runner release has an unexpected tag: ${tag}`);
    return version;
  }

  private async callGitHub<T>(request: GitHubRequest<T>, hint: string): Promise<T> {
    return this.guard(hint, () => this.github.client.request(request));
  }

  private pidFilePath(runnerDir: string) {
    return resolve(runnerDir, ".pid");
  }

  private async readStartTime(runnerDir: string): Promise<Date | undefined> {
    return attemptAsync(async () => (await stat(this.pidFilePath(runnerDir))).mtime);
  }

  private async hardLinkDir(source: string, dest: string) {
    await mkdir(dest, { recursive: true });

    const entries = await readdir(source, { withFileTypes: true });
    for (const entry of entries) {
      const srcPath = join(source, entry.name);
      const destPath = join(dest, entry.name);

      if (entry.isDirectory()) {
        await this.hardLinkDir(srcPath, destPath);
      } else {
        await link(srcPath, destPath);
      }
    }
  }

  private async detectVersion(runnerDir: string): Promise<string | null> {
    return (
      (await attemptAsync(async () => parseExternalsVersion(await readlink(join(runnerDir, "externals"))))) ?? null
    );
  }

  private async removeRunnerBinaries(runnerDir: string) {
    for (const dir of HARDLINK_DIRS) {
      await rm(join(runnerDir, dir), { force: true, recursive: true });
    }
    for (const dir of SYMLINK_DIRS) {
      await rm(join(runnerDir, dir), { force: true });
    }
    for (const pattern of ["*.sh", "*.sh.template"]) {
      const files = await Array.fromAsync(new Bun.Glob(pattern).scan(runnerDir));
      for (const file of files) {
        await rm(join(runnerDir, file), { force: true });
      }
    }
  }

  private stripBom(content: string) {
    return content.replace(/^\uFEFF/, "");
  }
}

async function subprocess(
  pending: Promise<{ exitCode: number; stderr: Buffer; stdout: Buffer }>,
  operation: string,
  tag: string,
): Promise<void> {
  const result = await pending;
  if (result.exitCode === 0) return;
  throw new Exit(`${operation} failed with exit code ${result.exitCode}`, outputTail(result), undefined, { tag });
}

function runnerTokenEnv(token: string): Record<string, string | undefined> {
  return { ...process.env, [RUNNER_TOKEN_ENV]: token };
}
