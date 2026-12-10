import { Exit } from "@r5n/cli-core";
import type { AnalysisServices } from "../analysis/contracts";
import type { LoadedConfig } from "../config/types";
import type { FileMode, Project, SkippedFile, SourceFile } from "../domain/source-target";
import { SYNTAX_ERROR_TAG } from "../syntax/syntax-error";
import { isExcluded, matches } from "./project-files";

export class ProjectAssembler {
  private readonly patterns: string[];
  private readonly files = new Map<string, SourceFile>();
  private readonly fileModes = new Map<string, FileMode>();
  private readonly configuration = new Map<string, string>();
  private readonly notes: string[] = [];
  private readonly skipped: SkippedFile[] = [];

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
    if (!matches(path, this.patterns)) return;
    const known = this.parsed.get(path);
    const file = known?.source === source ? known : await this.parse(path, source, label);
    if (!file) return;
    this.files.set(path, file);
    this.fileModes.set(path, mode);
  }

  private async parse(path: string, source: string, label?: string): Promise<SourceFile | undefined> {
    try {
      return await this.analysis.parse(path, source);
    } catch (error) {
      if (!(error instanceof Exit)) throw error;
      if (label) {
        this.notes.push(`${label}:${path} could not be parsed (${error.message}); it is supplied as plain text.`);
        return this.analysis.parseText(path, source);
      }
      if (error._tag !== SYNTAX_ERROR_TAG) throw error;
      this.skipped.push({ path, reason: error.message });
      return undefined;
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
      ...(this.skipped.length ? { skipped: this.skipped } : {}),
    };
  }
}
