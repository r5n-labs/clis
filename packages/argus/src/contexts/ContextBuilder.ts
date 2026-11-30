import { Exit } from "@r5n/cli-core";
import { MAX_REQUEST_BYTES } from "../constants";
import type { ContextMode, Question } from "../domain/question";
import type { ReviewContext } from "../domain/review-plan";
import type { Project, SourceTarget } from "../domain/source-target";
import { matches } from "../services/project-files";
import { SupportingContext } from "./SupportingContext";

const EXPANDED_SOURCE_BYTES = 85_000;
const SUPPORTING_BYTES = 16_000;
const ENVELOPE_RESERVE_BYTES = 2_000;
const QUESTION_KEY_BYTES = Buffer.byteLength(',"question":');

type Evidence = {
  source: string;
  related: ReadonlyMap<string, string>;
  unresolved: ReviewContext["unresolved"];
  scope?: string;
  notes: readonly string[];
  bytes: number;
};
type TargetMemo = { target: SourceTarget; evidence: Map<string, Evidence> };

function testName(target: SourceTarget): string {
  return `${target.owner}\0${target.name}`;
}

export class ContextBuilder {
  private memo?: TargetMemo;
  private readonly testNames = new Map<string, Set<string>>();
  private readonly questions = new WeakMap<Question, number>();

  constructor(
    private readonly project: Project,
    private readonly requestBytes = MAX_REQUEST_BYTES,
  ) {}

  build(target: SourceTarget, question: Question, expanded = false): ReviewContext {
    const file = this.project.files.get(target.path);
    const mode = expanded && question.context !== "file" ? "references" : question.context;
    const evidence = this.evidence(target, question, mode, expanded);
    const { unresolved, scope } = evidence;
    const related = new Map(evidence.related);
    const usedBytes = evidence.bytes + QUESTION_KEY_BYTES + this.questionBytes(question);
    const support = new SupportingContext(
      Math.min(SUPPORTING_BYTES, Math.max(0, this.requestBytes - usedBytes - ENVELOPE_RESERVE_BYTES)),
    );
    support.notes.push(...evidence.notes);
    this.project.analysis.contribute(this.project, target, support);
    if (mode === "references" || mode === "file")
      this.project.analysis.frameworkEvidence(this.project, target, support);
    const references = this.project.analysis.context(this.project, target.path).references;
    if (expanded && references && (target.group === "methods" || target.group === "tests"))
      support.usages(target, references);
    for (const [path, text] of support.related)
      related.set(path, [related.get(path), text].filter(Boolean).join("\n\n"));
    this.addExplicitFiles(target, question, related);
    return {
      language: file?.language ?? target.changeContext?.before.files.get(target.path)?.language ?? "Text",
      path: target.path,
      source: evidence.source,
      related: [...related].sort(([a], [b]) => a.localeCompare(b)).map(([path, text]) => ({ path, source: text })),
      ...(unresolved?.length ? { unresolved } : {}),
      ...(scope ? { referenceScope: scope } : {}),
      ...(support.notes.length ? { notes: [...new Set(support.notes)] } : {}),
    };
  }

  private evidence(target: SourceTarget, question: Question, mode: ContextMode, expanded: boolean): Evidence {
    if (target.group === "changes") return this.collectEvidence(target, question, mode, expanded);
    const { evidence } = this.targetMemo(target);
    const key = `${question.context}:${expanded}`;
    const known = evidence.get(key);
    if (known) return known;
    const collected = this.collectEvidence(target, question, mode, expanded);
    evidence.set(key, collected);
    return collected;
  }

  private collectEvidence(target: SourceTarget, question: Question, mode: ContextMode, expanded: boolean): Evidence {
    const prepared = this.project.analysis.prepareTarget(this.project, target, question.context, this.requestBytes);
    const notes = [...prepared.notes];
    const related = new Map<string, string>();
    let source = prepared.target.source;
    let unresolved: ReviewContext["unresolved"];
    let scope: string | undefined;
    if (mode === "file" && target.group !== "changes") source = this.project.files.get(target.path)?.source ?? source;
    if (mode === "target")
      source = [target.documentation, target.leadingComments ?? target.comments, target.source]
        .filter(Boolean)
        .join("\n");
    if (mode === "class" || mode === "references" || mode === "file") {
      const references = this.project.analysis.context(this.project, target.path).references;
      const selection =
        target.group === "changes"
          ? undefined
          : references?.select(prepared.target, {
              depth: mode === "class" ? 0 : expanded ? 2 : 1,
              fixtures: this.isTest(target),
              sourceBytes: expanded ? EXPANDED_SOURCE_BYTES : undefined,
            });
      if (selection) {
        if (mode !== "file") source = selection.source;
        for (const [path, text] of selection.related) related.set(path, text);
        unresolved = selection.unresolved;
        scope = selection.scope;
      } else if (mode === "references") {
        unresolved = this.changeReferences(target, question, related, notes, expanded);
      }
    }
    const bytes = Buffer.byteLength(JSON.stringify({ source, related: [...related], unresolved }));
    return { source, related, unresolved, scope, notes, bytes };
  }

  private questionBytes(question: Question): number {
    const known = this.questions.get(question);
    if (known !== undefined) return known;
    const { reviewQueues: _reviewQueues, ...contextQuestion } = question;
    const bytes = Buffer.byteLength(JSON.stringify(contextQuestion));
    this.questions.set(question, bytes);
    return bytes;
  }

  private targetMemo(target: SourceTarget): TargetMemo {
    if (this.memo?.target !== target) this.memo = { target, evidence: new Map() };
    return this.memo;
  }

  private isTest(target: SourceTarget): boolean {
    if (target.group === "tests") return true;
    let names = this.testNames.get(target.path);
    if (!names) {
      const targets = this.project.files.get(target.path)?.targets ?? [];
      names = new Set(targets.filter((entry) => entry.group === "tests").map(testName));
      this.testNames.set(target.path, names);
    }
    return names.has(testName(target));
  }

  private addExplicitFiles(target: SourceTarget, question: Question, related: Map<string, string>): void {
    for (const pattern of question.contextFiles) {
      const found = [...this.project.files.values()].filter((entry) => matches(entry.path, [pattern]));
      if (!found.length) throw new Exit(`Context pattern ${pattern} for ${question.id} matched no readable files`);
      for (const match of found) if (match.path !== target.path) related.set(match.path, match.source);
    }
  }

  private changeReferences(
    target: SourceTarget,
    question: Question,
    related: Map<string, string>,
    notes: string[],
    expanded: boolean,
  ): NonNullable<ReviewContext["unresolved"]> {
    if (!target.changeContext) return [];
    const unresolved: NonNullable<ReviewContext["unresolved"]> = [];
    for (const [version, project] of Object.entries(target.changeContext)) {
      notes.push(...(project.notes ?? []));
      const file = project.files.get(target.path);
      const root = file?.targets.find((entry) => entry.group === "files" || entry.group === "resources");
      if (!root) continue;
      const context = new ContextBuilder(project, this.requestBytes).build(
        root,
        { ...question, context: "references", contextFiles: [] },
        expanded,
      );
      for (const entry of context.related)
        related.set(`${version}:${entry.path}`, `Dependency from the ${version} version:\n${entry.source}`);
      for (const gap of context.unresolved ?? [])
        unresolved.push({ path: `${version}:${gap.path}`, expressions: gap.expressions });
    }
    notes.push(
      "Before dependencies come from the baseline commit; after dependencies come from the working tree. Callers, runtime configuration and intentional contract changes may still be missing.",
    );
    return unresolved;
  }
}
