import { Exit } from "@r5n/cli-core";
import type { AnalysisServices } from "../analysis/contracts";
import type { LoadedConfig } from "../config/types";
import type { FileMode, Project, SourceFile } from "../domain/source-target";
import { isExcluded, matches } from "./project-files";

export class ProjectAssembler {
  private readonly patterns: string[];
  private readonly files = new Map<string, SourceFile>();
  private readonly fileModes = new Map<string, FileMode>();
  private readonly configuration = new Map<string, string>();
  private readonly notes: string[] = [];

  constructor(
    private readonly loaded: LoadedConfig,
    private readonly analysis: AnalysisServices,
    private readonly parsed: ReadonlyMap<string, SourceFile> = new Map(),
  ) {
    this.patterns = [
      ...loaded.config.include,
      ...Object.values(loaded.config.questions).flatMap((questions) =>
        questions.flatMap((question) => question.contextFiles),
      ),
    ];
  }

  accepts(path: string): boolean {
    return (
      !isExcluded(path, this.loaded.config.exclude) && (matches(path, this.patterns) || this.analysis.needsFile(path))
    );
  }

  async add(path: string, source: string, mode: FileMode = "100644", label?: string): Promise<void> {
    if (!this.accepts(path)) return;
    if (source.includes("\0")) throw new Exit(`Selected file is binary: ${path}`);
    if (this.analysis.needsFile(path)) this.configuration.set(path, source);
    if (matches(path, this.patterns)) {
      const known = this.parsed.get(path);
      this.files.set(
        path,
        known?.source === source
          ? known
          : await (label ? this.parseLeniently(path, source, label) : this.analysis.parse(path, source)),
      );
      this.fileModes.set(path, mode);
    }
  }

  private async parseLeniently(path: string, source: string, label: string) {
    try {
      return await this.analysis.parse(path, source);
    } catch (error) {
      if (!(error instanceof Exit)) throw error;
      this.notes.push(`${label}:${path} could not be parsed (${error.message}); it is supplied as plain text.`);
      return this.analysis.parseText(path, source);
    }
  }

  build(): Project {
    const targets = [...this.files.values()]
      .filter((file) => matches(file.path, this.loaded.config.include))
      .flatMap((file) => file.targets);
    const ids = targets.map((target) => target.id);
    if (new Set(ids).size !== ids.length) throw new Exit("Ambiguous duplicate source target IDs");
    return {
      root: this.loaded.root,
      files: this.files,
      fileModes: this.fileModes,
      targets,
      analysis: this.analysis,
      configuration: this.configuration,
      ...(this.notes.length ? { notes: this.notes } : {}),
    };
  }
}
