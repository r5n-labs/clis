import { Exit } from "@r5n/cli-core";
import type { LoadedConfig } from "../config/types";
import type { FileMode, Project, SourceFile, SourceTarget } from "../domain/source-target";
import { git, readBlobs } from "../services/git-snapshot";
import { ProjectAssembler } from "../services/ProjectAssembler";
import { isExcluded, matches } from "../services/project-files";
import { changeDiffs, type FileChange } from "./change-diff";

const SHORT_COMMIT_LENGTH = 12;
const TREE_ENTRY = /^(100644|100755) blob ([a-f0-9]+)\t([\s\S]+)$/;
type ChangedFile = FileChange & { file?: SourceFile };
type BaselineEntry = { path: string; id: string; mode: FileMode };

export async function collectChanges(loaded: LoadedConfig, project: Project): Promise<SourceTarget[]> {
  if (!project.git) throw new Exit("Cannot collect changes: scan the project with a Git base revision");
  const { commit } = project.git;
  const baseline = await baselineProject(loaded, commit, project.git.prefix, project);
  const changes: ChangedFile[] = [];
  const skipped = new Set(project.skipped?.map((file) => file.path));
  for (const path of [...new Set([...project.git.changed, ...project.git.untracked])].sort()) {
    if (skipped.has(path) || !matches(path, loaded.config.include) || isExcluded(path, loaded.config.exclude)) continue;
    const file = project.git.tracked.has(path) || project.git.untracked.has(path) ? project.files.get(path) : undefined;
    if (!file && project.git.skipWorktree.has(path)) continue;
    const previous = baseline.files.get(path);
    if (!previous && !file) continue;
    const beforeMode = baseline.fileModes.get(path) ?? "100644";
    const afterMode = project.fileModes.get(path) ?? "100644";
    if (previous && file && previous.source === file.source && beforeMode === afterMode) continue;
    changes.push({
      path,
      file,
      before: previous ? { source: previous.source, mode: beforeMode } : undefined,
      after: file ? { source: file.source, mode: afterMode } : undefined,
    });
  }
  const diffs = await changeDiffs(changes);
  return changes.map(({ path, file, before, after }, index) => {
    const source = JSON.stringify({
      base: commit,
      diff: diffs[index],
      before: before?.source ?? "",
      after: after?.source ?? "",
    });
    return {
      id: `changes:${path}`,
      group: "changes",
      path,
      owner: path,
      name: path,
      line: 1,
      endLine: (after?.source ?? "").split("\n").length,
      source,
      comments: "",
      declarations: [],
      references: file?.references ?? [],
      calls: [],
      changeContext: { before: baseline, after: project },
    };
  });
}

async function baselineProject(
  loaded: LoadedConfig,
  commit: string,
  prefix: string,
  current: Project,
): Promise<Project> {
  const tree = await git(loaded.root, ["ls-tree", "-r", "-z", "--full-tree", commit]);
  const assembler = new ProjectAssembler(loaded, current.analysis, current.files);
  const entries: BaselineEntry[] = [];
  for (const record of tree.split("\0")) {
    const match = TREE_ENTRY.exec(record);
    const fullPath = match?.[3];
    const id = match?.[2];
    if (!fullPath?.startsWith(prefix) || !id) continue;
    const path = fullPath.slice(prefix.length);
    if (assembler.accepts(path)) entries.push({ path, id, mode: match?.[1] === "100755" ? "100755" : "100644" });
  }
  const blobs = await readBlobs(loaded.root, [...new Set(entries.map((entry) => entry.id))]);
  const label = `baseline ${commit.slice(0, SHORT_COMMIT_LENGTH)}`;
  for (const entry of entries) await assembler.add(entry.path, blobs.get(entry.id) ?? "", entry.mode, label);
  return assembler.build();
}
