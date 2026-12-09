import type { AnalysisServices } from "../analysis/contracts";
import type { TargetGroup } from "./question";

export type SourceTarget = {
  id: string;
  group: TargetGroup;
  path: string;
  owner: string;
  name: string;
  line: number;
  endLine: number;
  source: string;
  comments: string;
  leadingComments?: string;
  declarations: string[];
  references: string[];
  calls: string[];
  documentation?: string;
  strings?: string[];
  translation?: { id: string; context: string };
  changeContext?: { before: Project; after: Project };
};
export type SourceFile = {
  adapterId: string;
  language: string;
  path: string;
  source: string;
  references: string[];
  targets: SourceTarget[];
};
export type SkippedFile = { path: string; reason: string };
export type FileMode = "100644" | "100755";
export type GitSnapshot = {
  commit: string;
  prefix: string;
  changed: ReadonlySet<string>;
  tracked: ReadonlyMap<string, string>;
  untracked: ReadonlySet<string>;
  skipWorktree: ReadonlySet<string>;
  honourFileMode: boolean;
};
export type Project = {
  root: string;
  files: ReadonlyMap<string, SourceFile>;
  fileModes: ReadonlyMap<string, FileMode>;
  targets: SourceTarget[];
  analysis: AnalysisServices;
  configuration: ReadonlyMap<string, string>;
  git?: GitSnapshot;
  notes?: readonly string[];
  skipped?: readonly SkippedFile[];
};
