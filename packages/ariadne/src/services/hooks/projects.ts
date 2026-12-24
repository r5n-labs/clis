import { existsSync, readlinkSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { Exit } from "@r5n/cli-core";
import { type UserEnvironment, userHome } from "../integrations/user-paths";
import { FATAL, runGit, SUCCESS } from "../repo";
import { ARI_DIRECTORY, CONFIG_PATH, STATE_DIRECTORY } from "../store";
import { type ActiveWorkspace, type GitLocation, openActiveWorkspace } from "./active";

export type Project = {
  root: string;
  workspace: ActiveWorkspace | null;
  fault: string | null;
  gitDirectories: string[];
};
export type ProjectFinder = {
  at(path: string): Promise<Project | null>;
  governing(path: string): Promise<Project[]>;
  opened(): Project[];
};

type Repository = { root: string; gitDirectories: string[]; fault: string | null; located: GitLocation | null };

const GIT_DIRECTORY = ".git";
const PARENT = "..";
const NOT_IGNORED = 1;
const LINK_LIMIT = 40;
const DESCRIBE = [
  "rev-parse",
  "--show-toplevel",
  "--absolute-git-dir",
  "--git-common-dir",
  "--git-path",
  STATE_DIRECTORY,
];

export function projectFinder(): ProjectFinder {
  const repositories = new Map<string, Promise<Repository | null>>();
  const projects = new Map<string, Promise<Project>>();
  const governed = new Map<string, Promise<Project[]>>();
  const found: Project[] = [];

  const repositoryAt = (directory: string): Promise<Repository | null> =>
    remembered(repositories, directory, () => describeRepository(directory));

  const projectOf = (repository: Repository): Promise<Project> =>
    remembered(projects, repository.root, async () => {
      const project = await openProject(repository);
      found.push(project);
      return project;
    });

  const governingDirectory = async (directory: string): Promise<Project[]> => {
    if (!ancestors(directory).some((path) => holdsProject(path))) return [];
    const governing: Project[] = [];
    let inner: Repository | null = null;
    for (const candidate of ancestors(directory).filter((path) => existsSync(join(path, GIT_DIRECTORY)))) {
      const repository = await repositoryAt(candidate);
      if (repository === null) continue;
      if (inner !== null && (await isSeparate(inner, repository))) break;
      inner = repository;
      if (holdsProject(candidate)) governing.push(await projectOf(repository));
    }
    return governing;
  };

  const governing = (path: string): Promise<Project[]> => {
    const directory = existingDirectory(canonicalPath(path));
    return remembered(governed, directory, () => governingDirectory(directory));
  };

  return { at: async (path) => (await governing(path))[0] ?? null, governing, opened: () => found };
}

export function canonicalPath(path: string, links = LINK_LIMIT): string {
  const real = reachable(() => realpathSync(path));
  if (real !== null) return real;
  const parent = dirname(path);
  if (parent === path) return path;
  const located = join(canonicalPath(parent, links), basename(path));
  const link = links > 0 ? linkAt(located) : null;
  return link === null ? located : canonicalPath(resolve(dirname(located), link), links - 1);
}

export function linkAt(path: string): string | null {
  return reachable(() => readlinkSync(path));
}

export function isDirectory(path: string): boolean {
  return reachable(() => statSync(path).isDirectory()) ?? false;
}

export function inside(directory: string, path: string): string | null {
  const file = relative(directory, path);
  const components = file.split(sep);
  return components[0] === PARENT || isAbsolute(file) ? null : components.join("/");
}

function reachable<T>(read: () => T): T | null {
  try {
    return read();
  } catch {
    return null;
  }
}

function remembered<T>(known: Map<string, Promise<T>>, key: string, open: () => Promise<T>): Promise<T> {
  const before = known.get(key);
  if (before !== undefined) return before;
  const opened = open();
  known.set(key, opened);
  return opened;
}

function ancestors(directory: string): string[] {
  const parent = dirname(directory);
  return parent === directory ? [directory] : [directory, ...ancestors(parent)];
}

export function holdsProject(directory: string, env: UserEnvironment = process.env): boolean {
  if (!existsSync(join(directory, GIT_DIRECTORY)) || !existsSync(join(directory, ARI_DIRECTORY))) return false;
  return existsSync(join(directory, CONFIG_PATH)) || directory !== canonicalPath(userHome(env));
}

function existingDirectory(path: string): string {
  return isDirectory(path) || dirname(path) === path ? path : existingDirectory(dirname(path));
}

async function describeRepository(directory: string): Promise<Repository | null> {
  const result = await runGit(directory, DESCRIBE, { allowedExitCodes: [SUCCESS, FATAL] });
  if (result.exitCode !== SUCCESS) {
    return {
      fault: `git cannot read the repository at ${directory}`,
      gitDirectories: [join(directory, GIT_DIRECTORY)],
      located: null,
      root: directory,
    };
  }
  const [topLevel = "", gitDirectory = "", commonDirectory = "", stateDirectory = ""] = result.stdout.split("\n");
  if (canonicalPath(topLevel) !== directory) return null;
  const common = resolve(directory, commonDirectory);
  const gitDirectories = [gitDirectory, common].map((path) => canonicalPath(path));
  const located = { common, state: resolve(directory, stateDirectory) };
  return { fault: null, gitDirectories: [...new Set(gitDirectories)], located, root: directory };
}

async function isSeparate(inner: Repository, outer: Repository): Promise<boolean> {
  if (inner.fault === null && inner.gitDirectories.at(-1) === outer.gitDirectories.at(-1)) return true;
  if (outer.fault !== null) return false;
  const ignored = await runGit(outer.root, ["check-ignore", "-q", "--", inner.root], {
    allowedExitCodes: [SUCCESS, NOT_IGNORED, FATAL],
  });
  return ignored.exitCode === SUCCESS;
}

async function openProject({ fault, gitDirectories, located, root }: Repository): Promise<Project> {
  if (fault !== null) return { fault, gitDirectories, root, workspace: null };
  try {
    return { fault: null, gitDirectories, root, workspace: await openActiveWorkspace(root, located ?? undefined) };
  } catch (error) {
    if (!(error instanceof Exit)) throw error;
    return { fault: faultOf(error), gitDirectories, root, workspace: null };
  }
}

export function faultOf({ hint, message }: Exit): string {
  return hint === undefined ? message : `${message} (${hint})`;
}
