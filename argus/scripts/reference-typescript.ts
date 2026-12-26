import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { SourceFile, SourceTarget } from "../../packages/argus/src/domain/source-target";
import type {
  Binding,
  Expression,
  ModuleSymbols,
  Scope,
  Unit,
  Use,
} from "../../packages/argus/src/languages/typescript/symbols";
import { eachCase, failure, input, inputs, loadSource, type Query } from "./reference-kit";

type LiteralTarget = readonly [names: readonly [id: string, group: string, source: string], strings: string[] | null];
type LiteralFile = readonly [adapter: string, targets: readonly LiteralTarget[]];
type Reader = (path: string, source: string) => Promise<Parsed>;
type Parsed = { file: SourceFile; symbols: ModuleSymbols };
type Invocation = readonly [path: string, module: string | null, name: string, modifiers: string[], unbound: boolean];

const MODULES = ["bun:test", "vitest", "@jest/globals"];

async function conventions() {
  const { TestRunnerConvention } = await loadSource("frameworks/test-runners/TestRunnerConvention.ts");
  return MODULES.map((module) => new TestRunnerConvention(module));
}

async function typescriptReader(): Promise<Reader> {
  const { TypeScriptAdapter } = await loadSource("languages/typescript/TypeScriptAdapter.ts");
  const adapter = new TypeScriptAdapter(await conventions());
  return async (path, source) => {
    const file = await adapter.parse(path, source);
    return { file, symbols: adapter.modules.get(file) };
  };
}

function showTarget(target: SourceTarget): string {
  const { id, group, path, owner, name, line, endLine, source, comments } = target;
  const { leadingComments, declarations, references, calls, documentation, strings } = target;
  const evidence = [leadingComments ?? null, declarations, references, calls, documentation ?? null, strings ?? null];
  return JSON.stringify([id, group, path, owner, name, line, endLine, source, comments, ...evidence]);
}

class Numbers<T> {
  readonly items: T[] = [];
  private readonly known = new Map<T, number>();

  constructor(private readonly found: (item: T, number: number) => void = () => {}) {}

  of(item: T | undefined): number | null {
    if (item === undefined) return null;
    const known = this.known.get(item);
    if (known !== undefined) return known;
    const number = this.items.push(item) - 1;
    this.known.set(item, number);
    this.found(item, number);
    return number;
  }
}

function showSymbols(module: ModuleSymbols): string[] {
  const lines: string[] = [];
  const add = (label: string, ...values: unknown[]) => lines.push(`${label} ${JSON.stringify(values)}`);
  const scopes = new Numbers<Scope>();
  const tables = new Numbers<Scope["bindings"]>();
  const units = new Numbers<Unit>();
  const known = new Map<Expression, number>();
  const expression = (item: Expression | undefined): number | null => {
    if (item === undefined) return null;
    const number = known.get(item);
    if (number !== undefined) return number;
    const parts = {
      name: () => (item.kind === "name" ? [item.name, item.typePosition ?? false] : []),
      member: () => (item.kind === "member" ? [expression(item.receiver), item.name] : []),
      call: () => (item.kind === "call" ? [expression(item.callee)] : []),
      new: () => (item.kind === "new" ? [expression(item.callee)] : []),
      unknown: () => [],
    }[item.kind]();
    known.set(item, known.size);
    add("expression", item.kind, ...parts);
    return known.size - 1;
  };
  const uses = new Numbers<Use>((use) =>
    add("use", expression(use.expression), scopes.of(use.scope), use.unresolved ?? null),
  );
  const showUnit = (unit: Unit) => {
    add("unit", unit.id, unit.name, unit.kind, unit.source, unit.header, unit.documentation, unit.line, unit.endLine);
    add("at", unit.start, unit.end, scopes.of(unit.scope), scopes.of(unit.members), unit.role ?? null);
    add(
      "rests on",
      unit.uses.map((use) => uses.of(use)),
      unit.bases.map(expression),
    );
    add("gives", expression(unit.returnType), scopes.of(unit.returnScope), unit.target?.id ?? null);
  };
  const showBinding = (binding: Binding) => {
    const { imported, reassigned, reserved, member, overloadSignature, typeParameter } = binding;
    const flags = [reassigned, reserved, member, overloadSignature, typeParameter].map((flag) => Number(flag ?? false));
    return [
      binding.name,
      scopes.of(binding.scope),
      scopes.of(binding.evaluationScope),
      units.of(binding.unit),
      expression(binding.value),
      expression(binding.type),
      imported ? [imported.module, imported.name] : null,
      flags.join(""),
    ];
  };
  scopes.of(module.scope);
  const all = module.execution ? [...module.units, module.execution] : module.units;
  for (const unit of all) units.of(unit);
  for (const unit of all) showUnit(unit);
  for (const { name, local, module: from, imported, unit } of module.exports)
    add("export", name, local ?? null, from ?? null, imported ?? null, units.of(unit));
  for (const star of module.stars) add("star", star.module, units.of(star.unit));
  for (let next = 0; next < scopes.items.length; next++) {
    const scope = scopes.items[next];
    if (!scope) break;
    const marks = [scope.thisBoundary, scope.declarationBoundary].map((mark) => Number(mark ?? false)).join("");
    add("scope", scope.name, scopes.of(scope.parent), units.of(scope.owner), units.of(scope.thisOwner), marks);
    const shown = tables.items.length;
    const table = tables.of(scope.bindings);
    if (table !== shown) add("table of", table);
    else for (const [name, bindings] of scope.bindings) add("name", name, ...bindings.map(showBinding));
  }
  return lines;
}

function showParsed({ file, symbols }: Parsed): string[] {
  const { adapterId, language, path, references } = file;
  return [
    JSON.stringify([adapterId, language, path, references]),
    ...file.targets.map(showTarget),
    ...showSymbols(symbols),
  ];
}

function digest(lines: readonly string[]): string {
  return `${lines.length} ${createHash("sha256").update(lines.join("\n")).digest("hex")}`;
}

async function parsedLines(read: Reader, path: string, source: string): Promise<readonly string[]> {
  try {
    return showParsed(await read(path, source));
  } catch (error) {
    return [failure(error)];
  }
}

function projects(): ReadonlyMap<string, readonly (readonly [path: string, source: string])[]> {
  const sections = readFileSync(inputs[0] ?? "", "utf8")
    .replace(/^=== /, "")
    .slice(0, -1)
    .split("\n=== ");
  return new Map(
    sections.map((section) => {
      const [title = "", ...files] = section.split(/(?:^|\n)--- /);
      return [
        title,
        files.map((file) => {
          const end = file.indexOf("\n");
          return [file.slice(0, end), file.slice(end + 1)];
        }),
      ];
    }),
  );
}

export const typescriptQueries: Record<string, Query> = {
  "literal-usages": async () => {
    const { targetLiteralUsages } = await loadSource("analysis/literal-index.ts");
    const targets = (input(0) as LiteralFile[])
      .filter(([adapter]) => adapter === inputs[1])
      .flatMap(([, entries]) => entries)
      .map(([[id, group, source], strings]) => ({ id, group, source, strings: strings ?? undefined }))
      .filter((target) => target.group === "methods");
    const usages = targetLiteralUsages(() => targets);
    return eachCase(input(2) as string[], (literal) =>
      usages(literal).map((usage: { target: { id: string }; evidence(): Record<string, Iterable<string>> }) => {
        const { source, strings, related } = usage.evidence();
        return [usage.target.id, source, [...(strings ?? [])], related];
      }),
    );
  },
  "typescript-conventions": async () => {
    const runners = await conventions();
    return eachCase(input(0) as Invocation[], ([path, module, name, modifiers, unbound]) =>
      runners
        .map((runner) => runner.classify({ path, name, module: module ?? undefined, modifiers, unbound }))
        .filter(Boolean),
    );
  },
  "typescript-paths": async () => {
    const { TypeScriptAdapter } = await loadSource("languages/typescript/TypeScriptAdapter.ts");
    const adapter = new TypeScriptAdapter();
    return eachCase(input(0) as string[], (path) => adapter.supports(path));
  },
  "typescript-files": async () => {
    const read = await typescriptReader();
    const answers: string[] = [];
    for (const [path, source] of projects().get(inputs[1] ?? "") ?? [])
      answers.push(`# ${path}`, ...(await parsedLines(read, path, source)));
    return answers.join("\n");
  },
  "typescript-digests": async () => {
    const read = await typescriptReader();
    const answers: string[] = [];
    for (const [title, files] of projects())
      for (const [path, source] of files)
        answers.push(`${title} ${path} ${digest(await parsedLines(read, path, source))}`);
    return answers.join("\n");
  },
  "typescript-corpus": async () => {
    const read = await typescriptReader();
    const answers: string[] = [];
    for (const path of readFileSync(inputs[0] ?? "", "utf8")
      .trimEnd()
      .split("\n"))
      answers.push(`${path} ${digest(await parsedLines(read, path, readFileSync(path, "utf8")))}`);
    return answers.join("\n");
  },
};
