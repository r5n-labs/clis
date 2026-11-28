import { spawn } from "node:child_process";
import { once } from "node:events";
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
  writeFile,
} from "node:fs/promises";
import { join, resolve } from "node:path";
import { Exit } from "@r5n/cli-core";
import { object, string } from "banditypes";
import {
  APP_CREDENTIALS_HINT,
  type CredentialsKind,
  GitHubApiError,
  type GitHubConnection,
  type GitHubRequest,
  tokenSchema,
} from "../github";
import type { JobHooksConfig, Profile } from "../types";
import type { GitHubTarget } from "./github-url";
import { describeGitHubTarget, parseGitHubUrl } from "./github-url";
import type { JobHookSync } from "./job-hooks";
import { resolveJobHooks, writeJobHooks } from "./job-hooks";
import { DIAG_DIR, discoverLogFiles } from "./log-files";
import { parseExternalsVersion } from "./runner-version";
import type { DownloadResult, RunnerInfo, RunnerLogFile, RunnerProvider } from "./types";

const RUNNER_REPO = "actions/runner";
const PLATFORM_MAP = { linux: "linux-x64", osx: "osx-arm64", windows: "win-x64" } as const;
const HARDLINK_DIRS = ["bin"];
const SYMLINK_DIRS = ["externals"];
const FIRST_PROCESS_ID = 1;
const STOP_TIMEOUT_MS = 5_000;
const STOP_POLL_MS = 50;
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
      await Bun.$`curl --fail --silent --show-error --location -o ${tarballPath} ${downloadUrl}`;
      await Bun.$`tar xzf ${tarballPath} -C ${stagingDir}`;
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

  async create(ids: string[]): Promise<RunnerInfo[]> {
    const hooks = resolveJobHooks(this.profile.jobHooks);
    const shared = await this.ensureDownloaded();
    const runners: RunnerInfo[] = [];

    for (const id of ids) {
      const runnerDir = join(this.profile.directory, id);
      if (existsSync(runnerDir)) {
        throw new Exit(
          `Runner directory already exists: ${runnerDir}`,
          "Remove or recover this runner before creating it again",
        );
      }
      try {
        await this.setupRunnerDir(shared, runnerDir);
        await this.registerRunner(runnerDir, id, hooks);
      } catch (error) {
        if (!existsSync(join(runnerDir, ".runner"))) {
          await rm(runnerDir, { force: true, recursive: true });
        }
        throw error;
      }
      runners.push({ directory: runnerDir, id, name: id, status: "registered" });
    }

    return runners;
  }

  async remove(ids: string[]): Promise<void> {
    for (const id of ids) {
      const runnerDir = join(this.profile.directory, id);
      if (!existsSync(join(runnerDir, ".runner"))) {
        await this.stop([id]);
        continue;
      }

      const token = await this.fetchRemovalToken(runnerDir);
      await this.stop([id]);
      const result = await Bun.$`bash ./config.sh remove`.cwd(runnerDir).env(runnerTokenEnv(token)).quiet().nothrow();
      if (result.exitCode !== 0) {
        throw new Exit(
          `Failed to deregister runner ${id}`,
          result.stderr.toString().trim() || "Runner files have been preserved; retry removal",
        );
      }
    }
  }

  async start(ids: string[]): Promise<void> {
    for (const id of ids) {
      const runnerDir = join(this.profile.directory, id);
      const existingPid = await this.readPidFile(runnerDir);
      if (existingPid && this.isProcessRunning(existingPid)) continue;

      const proc = spawn("bash", ["./run.sh"], { cwd: resolve(runnerDir), detached: true, stdio: "ignore" });
      await once(proc, "spawn");
      if (proc.pid === undefined) throw new Exit(`Failed to start runner ${id}`);
      proc.unref();
      await this.writePidFile(runnerDir, proc.pid);
    }
  }

  async stop(ids: string[]): Promise<void> {
    for (const id of ids) {
      const runnerDir = join(this.profile.directory, id);
      const pid = await this.readPidFile(runnerDir);
      if (pid && this.isProcessRunning(pid)) {
        try {
          process.kill(-pid, "SIGTERM");
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
          try {
            process.kill(pid, "SIGTERM");
          } catch (cause) {
            if ((cause as NodeJS.ErrnoException).code !== "ESRCH") throw cause;
          }
        }
        const deadline = Date.now() + STOP_TIMEOUT_MS;
        while (this.isProcessRunning(pid)) {
          if (Date.now() >= deadline)
            throw new Exit(`Runner ${id} did not stop`, "Wait for its current job to finish and retry");
          await Bun.sleep(STOP_POLL_MS);
        }
      }

      await this.removePidFile(runnerDir);
    }
  }

  async list(): Promise<RunnerInfo[]> {
    const runnersDir = this.profile.directory;
    if (!existsSync(runnersDir)) return [];

    const entries = await readdir(runnersDir, { withFileTypes: true });
    const runners: RunnerInfo[] = [];

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const runnerDir = join(runnersDir, entry.name);
      runners.push(await this.getRunnerStatus(runnerDir, entry.name));
    }

    return runners;
  }

  async currentVersion(id: string): Promise<string | null> {
    const runnerDir = join(this.profile.directory, id);
    return this.detectVersion(runnerDir);
  }

  async logFiles(id: string): Promise<RunnerLogFile[]> {
    return discoverLogFiles(join(this.profile.directory, id, DIAG_DIR));
  }

  async update(ids: string[]): Promise<void> {
    const hooks = resolveJobHooks(this.profile.jobHooks);
    const sharedPath = await this.ensureDownloaded();

    for (const id of ids) {
      const runnerDir = join(this.profile.directory, id);
      await this.removeRunnerBinaries(runnerDir);
      await this.setupRunnerDir(sharedPath, runnerDir);
      await writeJobHooks(runnerDir, hooks);
    }
  }

  async configureJobHooks(id: string): Promise<JobHookSync> {
    const hooks = resolveJobHooks(this.profile.jobHooks);
    const runnerDir = join(this.profile.directory, id);
    if (!existsSync(join(runnerDir, ".runner"))) return { envChanged: false, scriptsChanged: false };
    return writeJobHooks(runnerDir, hooks);
  }

  private async getRunnerStatus(runnerDir: string, id: string): Promise<RunnerInfo> {
    const name = await this.readRunnerName(runnerDir);
    const pid = await this.readPidFile(runnerDir);
    const isRunning = pid !== null && this.isProcessRunning(pid);

    let status: RunnerInfo["status"] = "unknown";
    if (isRunning) status = "running";
    else if (existsSync(join(runnerDir, ".runner"))) status = "registered";

    const startedAt = isRunning ? await this.readStartTime(runnerDir) : undefined;

    return { directory: runnerDir, id, name, pid: isRunning ? pid : undefined, startedAt, status };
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
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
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
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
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

  private async setupRunnerDir(sharedPath: string, runnerDir: string) {
    await mkdir(runnerDir, { recursive: true });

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

    await Bun.$`bash ./config.sh ${configArgs}`.cwd(runnerDir).env(runnerTokenEnv(token)).quiet();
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
      permissionHint(this.github.credentials.kind, target),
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
    try {
      return await this.github.client.request(request);
    } catch (error) {
      throw error instanceof GitHubApiError ? new Exit(error.message, hint) : error;
    }
  }

  private pidFilePath(runnerDir: string) {
    return resolve(runnerDir, ".pid");
  }

  private async writePidFile(runnerDir: string, pid: number) {
    await writeFile(this.pidFilePath(runnerDir), String(pid));
  }

  private async readPidFile(runnerDir: string): Promise<number | null> {
    try {
      const content = await readFile(this.pidFilePath(runnerDir), "utf-8");
      const pid = Number(content.trim());
      return Number.isSafeInteger(pid) && pid > FIRST_PROCESS_ID ? pid : null;
    } catch {
      return null;
    }
  }

  private async readStartTime(runnerDir: string): Promise<Date | undefined> {
    try {
      return (await stat(this.pidFilePath(runnerDir))).mtime;
    } catch {
      return undefined;
    }
  }

  private async removePidFile(runnerDir: string) {
    try {
      await unlink(this.pidFilePath(runnerDir));
    } catch {}
  }

  private async readRunnerName(runnerDir: string): Promise<string> {
    try {
      const content = await readFile(join(runnerDir, ".runner"), "utf-8");
      return JSON.parse(this.stripBom(content)).agentName ?? "unknown";
    } catch {
      return "unknown";
    }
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
    try {
      const target = await readlink(join(runnerDir, "externals"));
      return parseExternalsVersion(target);
    } catch {
      return null;
    }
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

  private isProcessRunning(pid: number): boolean {
    try {
      process.kill(pid, 0);
      return true;
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === "EPERM";
    }
  }
}

function runnerTokenEnv(token: string): Record<string, string | undefined> {
  return { ...process.env, [RUNNER_TOKEN_ENV]: token };
}

function permissionHint(kind: CredentialsKind, target: GitHubTarget): string {
  switch (kind) {
    case "app":
      return target.kind === "repo"
        ? "The GitHub App needs the Administration repository permission (read and write) on the repository"
        : "The GitHub App needs the Self-hosted runners organisation permission (read and write)";
    case "gh":
      return target.kind === "repo" ? "gh needs admin access to the repository" : "gh needs the admin:org scope";
  }
}
