import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import type { ConfigManager } from "@r5n/cli-core";
import { GENERATED_WORKFLOW_PATHS, GITHUB_WORKFLOW_PATHS, GITLAB_SISYPHUS_FILE, hasGitLabJob } from "../ci/CiGenerator";
import { DEFAULT_CONFIG_DIR, DEFAULT_CONFIG_FILE } from "../constants";
import type { SisyphusConfig } from "../types";
import { STONE_ID_PATTERN, StoneManager } from "./StoneManager";

const WALK_LIMIT = 32;
const WORKFLOW_FILE_LIMIT = 50;
const KIBIBYTE = 1024;
const WORKFLOW_PREFIX_BYTES = 64 * KIBIBYTE;
const GIT_ENTRY = ".git";
const GITDIR_LINE = /^gitdir:\s*(.+?)\s*$/m;
const ACTIVE_LEDGER = join("sisyphus", "release", "active.json");
const CONFIG_PATH = join(DEFAULT_CONFIG_DIR, DEFAULT_CONFIG_FILE);
const WORKFLOWS_DIR = join(".github", "workflows");
const WORKFLOW_FILE = /\.ya?ml$/;
const SISYPHUS_MENTIONS = ["@r5n/sisyphus", "sis "];
const SISYPHUS_PIN = /@r5n\/sisyphus@([0-9A-Za-z.+-]+)/;
const STONE_FILE_SUFFIX = ".json";

export type GitLocation =
  | { kind: "environment" }
  | { kind: "none" }
  | { kind: "found"; root: string; gitDir: string | undefined };

export type CiSelection = "all" | "create-stone" | "release";

export type CiState =
  | { kind: "missing" }
  | { kind: "installed" }
  | { kind: "outdated"; pinned: string; selection: CiSelection };

export type ProjectSetup = "monorepo" | "single" | "unknown";

export type RepositoryState = {
  config: "missing" | "readable" | "unreadable";
  configPath: string;
  git: GitLocation;
  ledger?: string;
  configuredRoot?: string;
  setup?: ProjectSetup;
  stones?: number;
  baseline?: string;
  ci?: CiState;
};

export type RepositoryStateInput = {
  config: ConfigManager<SisyphusConfig>;
  cwd: string;
  env: Record<string, string | undefined>;
  version: string | undefined;
};

export function readRepositoryState(input: RepositoryStateInput): RepositoryState {
  const { config, cwd } = input;
  const git = findGit(cwd, input.env);
  const ledger = git.kind === "found" ? findActiveLedger(git.gitDir) : undefined;
  const base = { configPath: config.path, git, ledger };

  if (!config.exists()) {
    const stopAt = git.kind === "found" ? git.root : undefined;
    return { ...base, config: "missing", configuredRoot: findConfiguredRoot(cwd, stopAt), setup: readSetup(cwd) };
  }
  if (config.failure) return { ...base, config: "unreadable" };

  return {
    ...base,
    baseline: config.get("lastStone").commit,
    ci: readCiState(cwd, input.version),
    config: "readable",
    stones: countStones(resolve(cwd, new StoneManager(config).getStoragePaths()[1])),
  };
}

function findGit(cwd: string, env: Record<string, string | undefined>): GitLocation {
  if (env.GIT_DIR !== undefined || env.GIT_WORK_TREE !== undefined) return { kind: "environment" };

  let directory = cwd;
  for (let level = 0; level < WALK_LIMIT; level++) {
    const entry = join(directory, GIT_ENTRY);
    if (existsSync(entry)) return { gitDir: resolveGitDir(entry, directory), kind: "found", root: directory };

    const parent = dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }
  return { kind: "none" };
}

function resolveGitDir(entry: string, directory: string): string | undefined {
  if (isDirectory(entry)) return entry;

  const target = attempt(() => GITDIR_LINE.exec(readFileSync(entry, "utf8"))?.[1]);
  if (target === undefined) return undefined;

  const gitDir = resolve(directory, target);
  return isDirectory(gitDir) ? gitDir : undefined;
}

function findActiveLedger(gitDir: string | undefined): string | undefined {
  if (gitDir === undefined) return undefined;

  const ledger = join(gitDir, ACTIVE_LEDGER);
  return existsSync(ledger) ? ledger : undefined;
}

function findConfiguredRoot(cwd: string, stopAt: string | undefined): string | undefined {
  let directory = cwd;
  for (let level = 0; level < WALK_LIMIT && directory !== stopAt; level++) {
    const parent = dirname(directory);
    if (parent === directory) return undefined;

    directory = parent;
    if (existsSync(join(directory, CONFIG_PATH))) return relative(cwd, directory);
  }
  return undefined;
}

function readSetup(cwd: string): ProjectSetup {
  const manifest = attempt(() => JSON.parse(readFileSync(join(cwd, "package.json"), "utf8")) as unknown);
  if (typeof manifest !== "object" || manifest === null || Array.isArray(manifest)) return "unknown";
  return "workspaces" in manifest ? "monorepo" : "single";
}

function countStones(stonesDir: string): number | undefined {
  if (!existsSync(stonesDir)) return 0;

  const files = attempt(() => readdirSync(stonesDir));
  if (files === undefined) return undefined;

  const ids = files
    .filter((file) => file.endsWith(STONE_FILE_SUFFIX))
    .map((file) => file.slice(0, -STONE_FILE_SUFFIX.length));
  return ids.every((id) => STONE_ID_PATTERN.test(id)) ? ids.length : undefined;
}

function readCiState(cwd: string, version: string | undefined): CiState | undefined {
  const generated = GENERATED_WORKFLOW_PATHS.map((path) => resolve(cwd, path)).filter((path) => existsSync(path));
  if (generated.length === 0) return fromMentions(mentionsSisyphus(cwd));

  const contents = generated.map((path) => ({ content: readPrefix(path), path }));
  if (contents.some((entry) => entry.content === undefined)) return undefined;

  if (version === undefined) return { kind: "installed" };

  const pinned = contents
    .map((entry) => SISYPHUS_PIN.exec(entry.content ?? "")?.[1])
    .find((pin) => pin !== undefined && pin !== version);
  if (pinned === undefined) return { kind: "installed" };

  const selection = installedSelection(cwd, contents);
  return selection === undefined ? undefined : { kind: "outdated", pinned, selection };
}

function fromMentions(mentioned: boolean | undefined): CiState | undefined {
  if (mentioned === undefined) return undefined;
  return mentioned ? { kind: "installed" } : { kind: "missing" };
}

function mentionsSisyphus(cwd: string): boolean | undefined {
  const directory = resolve(cwd, WORKFLOWS_DIR);
  if (!existsSync(directory)) return false;

  const files = attempt(() =>
    readdirSync(directory)
      .filter((file) => WORKFLOW_FILE.test(file))
      .sort(),
  );
  if (files === undefined) return undefined;

  const contents = files.slice(0, WORKFLOW_FILE_LIMIT).map((file) => readPrefix(join(directory, file)));
  if (contents.some((content) => content === undefined)) return undefined;
  return contents.some((content) => SISYPHUS_MENTIONS.some((mention) => content?.includes(mention)));
}

function installedSelection(
  cwd: string,
  contents: readonly { content: string | undefined; path: string }[],
): CiSelection | undefined {
  const gitlab = contents.find((entry) => entry.path === resolve(cwd, GITLAB_SISYPHUS_FILE))?.content ?? "";
  const installed = (type: "create-stone" | "release") =>
    existsSync(resolve(cwd, GITHUB_WORKFLOW_PATHS[type])) || hasGitLabJob(gitlab, type);
  const createStone = installed("create-stone");
  const release = installed("release");

  if (createStone && release) return "all";
  if (createStone) return "create-stone";
  return release ? "release" : undefined;
}

function readPrefix(path: string): string | undefined {
  return attempt(() => {
    const descriptor = openSync(path, "r");
    try {
      const buffer = Buffer.alloc(WORKFLOW_PREFIX_BYTES);
      const length = readSync(descriptor, buffer, 0, WORKFLOW_PREFIX_BYTES, 0);
      return buffer.toString("utf8", 0, length);
    } finally {
      closeSync(descriptor);
    }
  });
}

function isDirectory(path: string): boolean {
  return attempt(() => statSync(path).isDirectory()) ?? false;
}

function attempt<T>(read: () => T): T | undefined {
  try {
    return read();
  } catch {
    return undefined;
  }
}
