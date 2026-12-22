import { basename, dirname, join } from "node:path";
import { acceptCommand } from "../../domain/commands";
import { matchesAny } from "../../domain/glob";
import { holdsAriState, scopedPaths } from "../ari-paths";
import { FATAL, runGit, SUCCESS, splitNul } from "../repo";
import { AGENT_WRITABLE_ARI, ARI_DIRECTORY, isAriPath } from "../store";
import { homeProblem } from "./home-guard";
import { canonicalPath, inside, linkAt, type Project, type ProjectFinder } from "./projects";
import { artifactsOf } from "./scope";

export type WriteTarget = { kind: "directory" | "file" | "removed"; path: string };

type ProjectWrite = Pick<WriteTarget, "kind"> & { file: string };

export const ANY_FILE = "x";
const ANY_DEPTH = /\*\*.*/;
const GIT_ENTRY = ".git";
const PROTECTED_GIT = [
  /^(?:ari|hooks|info)(?:\/|$)/,
  /^(?:HEAD|commondir|config(?:\.worktree)?|gitdir|objects|packed-refs|refs|worktrees)$/,
  /^(?:objects|refs|worktrees)\/(?!.*\.lock$)/,
];
const WITHIN = "; pass the paths to change instead of their directory";
const NUL = "\0";
const NOT_IGNORED = 1;

export async function editProblem(projects: ProjectFinder, path: string): Promise<string | null> {
  const home = await homeProblem(projects, { kind: "file", path });
  if (home !== null) return home;
  const target = canonicalPath(path);
  const governing = await projects.governing(target);
  const guarded = gitProblem(projects.opened(), target);
  if (guarded !== null) return guarded;
  const reasons = governing.flatMap((project) => {
    const file = inside(project.root, target);
    return file === null || file.length === 0 ? [] : (fileProblem(project, file) ?? []);
  });
  return reasons[0] ?? null;
}

export async function writeProblems(projects: ProjectFinder, targets: readonly WriteTarget[]): Promise<string[]> {
  const reasons: string[] = [];
  const byProject = new Map<Project, ProjectWrite[]>();
  for (const { kind, path } of targets) {
    const unlinked = kind === "removed" && linkAt(path) !== null;
    const target = unlinked ? join(canonicalPath(dirname(path)), basename(path)) : canonicalPath(path);
    const governing = await projects.governing(target);
    const guarded = gitProblem(projects.opened(), target);
    if (guarded !== null) reasons.push(guarded);
    const contained = kind === "removed" ? projects.opened().filter(({ root }) => inside(target, root) !== null) : [];
    for (const project of new Set([...governing, ...contained])) {
      const writes = byProject.get(project) ?? [];
      byProject.set(project, [...writes, { file: inside(project.root, target) ?? "", kind }]);
    }
  }
  for (const [project, writes] of byProject) reasons.push(...(await projectProblems(project, writes)));
  return reasons;
}

async function projectProblems(project: Project, writes: readonly ProjectWrite[]): Promise<string[]> {
  const removed = writes.filter(({ kind }) => kind === "removed").map(({ file }) => file);
  const known = removed.length === 0 ? [] : await knownFiles(project, removed);
  const removals = removed.flatMap((file) => {
    const files = known.filter((name) => file.length === 0 || name === file || name.startsWith(`${file}/`));
    const reasons = files.flatMap((name) => {
      const reason = fileProblem(project, name);
      return reason === null ? [] : `${reason}${name === file ? "" : WITHIN}`;
    });
    return reasons.slice(0, 1);
  });
  const written = writes.flatMap(({ file, kind }) => {
    if (kind === "removed" || file.length === 0) return [];
    const reason = kind === "file" ? fileProblem(project, file) : directoryProblem(project, file);
    const name = kind === "file" ? file : `${file}/`;
    return reason === null ? [] : [{ guarded: protectedProblem(project, file) !== null, name, reason }];
  });
  const ignored = await ignoredFiles(
    project.root,
    written.filter(({ guarded }) => !guarded).map(({ name }) => name),
  );
  return [...removals, ...written.filter(({ name }) => !ignored.has(name)).map(({ reason }) => reason)];
}

export function isProtectedState(file: string): boolean {
  return isAriPath(file) && !matchesAny(file, AGENT_WRITABLE_ARI);
}

function protectedProblem(project: Project, file: string): string | null {
  if (isProtectedState(file)) return `${file} is written only by ari; use ari commands instead of editing it`;
  const task = project.workspace?.task ?? null;
  if (task === null) return null;
  const locked = Object.hasOwn(task.record.lockHashes, file) || matchesAny(file, task.contract.lock);
  return locked ? `${file} is locked by task "${task.contract.id}" and must stay unchanged` : null;
}

function fileProblem(project: Project, file: string, covers = matchesAny): string | null {
  const guarded = protectedProblem(project, file);
  if (guarded !== null || isUnscopedState(project, file)) return guarded;
  const fault = project.fault ?? project.workspace?.drift ?? null;
  if (fault !== null) return `ari cannot check ${file}: ${fault}`;
  const task = project.workspace?.task ?? null;
  if (task === null || covers(file, task.contract.scope)) return null;
  const { id, scope } = task.contract;
  return `${file} is outside the scope of task "${id}" (${scope.join(", ")}); ask a person to change the scope and accept the change ('${acceptCommand(id)}')`;
}

function isUnscopedState(project: Project, file: string): boolean {
  return isAriPath(file) && scopedPaths([file], taskArtifacts(project)).length === 0;
}

function taskArtifacts({ root, workspace }: Project): string[] {
  const task = workspace?.task ?? null;
  return task === null ? [] : artifactsOf(root, task.contract);
}

function directoryProblem(project: Project, directory: string): string | null {
  const probe = `${directory}/${ANY_FILE}`;
  if (fileProblem(project, probe) === null) return null;
  const opensState = protectedProblem(project, probe) === null && holdsAriState(directory, taskArtifacts(project));
  return opensState ? null : fileProblem(project, directory, reaches);
}

function reaches(directory: string, scope: readonly string[]): boolean {
  const depth = directory.split("/").length;
  const above = scope.map((glob) => glob.replace(ANY_DEPTH, "**").split("/").slice(0, depth).join("/"));
  return matchesAny(directory, above);
}

function gitProblem(projects: readonly Project[], target: string): string | null {
  const guarded = projects.some(
    ({ gitDirectories, root }) =>
      inside(join(root, GIT_ENTRY), target) === "" || gitDirectories.some((directory) => guards(directory, target)),
  );
  return guarded ? `${basename(target)} belongs to git and to ari's own state; use git and ari commands instead` : null;
}

function guards(directory: string, target: string): boolean {
  const file = inside(directory, target);
  return file !== null && PROTECTED_GIT.some((pattern) => pattern.test(file));
}

async function knownFiles({ root, workspace }: Project, paths: readonly string[]): Promise<string[]> {
  const listed = await runGit(
    root,
    [
      "--literal-pathspecs",
      ...["ls-files", "-z", "-co", "--exclude-standard", "--"],
      ...paths.map((path) => (path.length === 0 ? "." : path)),
    ],
    { allowedExitCodes: [SUCCESS, FATAL] },
  );
  const found = listed.exitCode === SUCCESS ? splitNul(listed.stdout) : paths;
  return [...Object.keys(workspace?.task?.record.lockHashes ?? {}), ARI_DIRECTORY, ...found];
}

async function ignoredFiles(root: string, files: readonly string[]): Promise<ReadonlySet<string>> {
  if (files.length === 0) return new Set();
  const result = await runGit(root, ["check-ignore", "-z", "--stdin"], {
    allowedExitCodes: [SUCCESS, NOT_IGNORED, FATAL],
    stdin: [...new Set(files)].join(NUL),
  });
  return new Set(result.exitCode === SUCCESS ? splitNul(result.stdout) : []);
}
