import { basename } from "node:path";
import type { Node } from "web-tree-sitter";
import type { SourceCapabilities } from "../../analysis/contracts";
import { SourceAdapter } from "../../analysis/contracts";
import { targetLiteralUsages } from "../../analysis/literal-index";
import { ONE_BASED_LINE } from "../../constants";
import type { Project, SourceFile, SourceTarget } from "../../domain/source-target";
import { syntaxNotUnderstood } from "../../syntax/syntax-error";
import type { TreeSitterParser } from "../../syntax/TreeSitterParser";
import { GDScriptReferences } from "./GDScriptReferences";
import { gdscriptParser } from "./parser";
import type { ScriptRuntime } from "./runtime";
import { StandaloneRuntime } from "./runtime";
import { memberAnnotation, type SourceLayout, sourceLayout } from "./source-layout";
import { classSymbols } from "./source-symbols";
import { InvalidLiteral } from "./string-literals";
import type { ClassSymbols, DeclarationSymbols } from "./symbols";

const CLASS_STATEMENT = "class_name_statement";
const FUNCTION = "function_definition";
const CONSTRUCTOR = "constructor_definition";
const CLASS = "class_definition";
type Scope = {
  scope: Node;
  definition?: Node;
  owner: string;
  path: string;
  layout: SourceLayout;
  targets: SourceTarget[];
  headers: string[];
  symbols: ClassSymbols[];
};
type Declarations = { symbols: DeclarationSymbols[]; sources: string[]; references: string[] };
type TargetOptions = {
  path: string;
  owner: string;
  layout: SourceLayout;
  group: SourceTarget["group"];
  name: string;
  parent?: Node;
};

export class GDScriptAdapter extends SourceAdapter {
  readonly id = "gdscript";
  readonly language = "GDScript (Godot 4)";
  private readonly parsedSymbols = new WeakMap<SourceFile, ClassSymbols[]>();

  constructor(
    private readonly runtime: (project: Project) => ScriptRuntime = () => new StandaloneRuntime(),
    private readonly prepareRuntime: () => Promise<void> = async () => undefined,
  ) {
    super();
  }

  supports(path: string): boolean {
    return path.endsWith(".gd");
  }

  createContext(project: Project): SourceCapabilities {
    const references = new GDScriptReferences(
      project,
      (file) => this.parsedSymbols.get(file) ?? [],
      this.runtime(project),
    );
    return {
      references,
      declarations: (path) => references.resourceSchema(path),
      literalUsages: targetLiteralUsages(() =>
        project.targets.filter(
          (target) => target.group === "methods" && project.files.get(target.path)?.adapterId === this.id,
        ),
      ),
    };
  }

  async parse(path: string, source: string): Promise<SourceFile> {
    const [parser] = await Promise.all([gdscriptParser(), this.prepareRuntime()]);
    try {
      return this.extract(parser, path, source);
    } catch (error) {
      if (error instanceof InvalidLiteral)
        throw syntaxNotUnderstood("Unsupported GDScript string literal", path, error.position);
      throw error;
    }
  }

  private extract(parser: TreeSitterParser, path: string, source: string): SourceFile {
    return parser.read(path, source, (root) => {
      const owner =
        root.namedChildren.find((node) => node.type === CLASS_STATEMENT)?.childForFieldName("name")?.text ??
        basename(path, ".gd");
      const targets: SourceTarget[] = [];
      const symbols: ClassSymbols[] = [];
      const layout = sourceLayout(source);
      this.visitScope({ scope: root, owner, path, layout, targets, headers: [], symbols });
      targets.push({ ...this.target(root, { path, owner, layout, group: "files", name: basename(path) }), source });
      const file = this.sourceFile({ path, source, references: layout.facts(root).references, targets });
      this.parsedSymbols.set(file, symbols);
      return file;
    });
  }

  private visitScope(options: Scope): void {
    const { scope, owner, path, layout, targets } = options;
    const declarations = this.collectDeclarations(options);
    options.symbols.push(
      classSymbols({ scope, owner, declarations: declarations.symbols, definition: options.definition }),
    );
    targets.push({
      ...this.target(options.definition ?? scope, { path, owner, layout, group: "classes", name: owner }),
      declarations: declarations.sources,
      documentation: this.classDocumentation(options),
    });
    for (const node of scope.namedChildren) {
      if (node.type === CLASS) this.visitNestedClass(node, options);
      if (node.type === FUNCTION || node.type === CONSTRUCTOR) this.collectMethod(node, options, declarations);
    }
  }

  private classDocumentation({ scope, definition, layout }: Scope): string {
    const documentation = definition ? layout.leadingContext(definition).comments : [];
    for (const node of scope.namedChildren) {
      if (
        [FUNCTION, CONSTRUCTOR, CLASS, "variable_statement", "const_statement", "signal_statement"].includes(node.type)
      )
        break;
      if (node.type === "comment") documentation.push(node.text);
    }
    return documentation.join("\n");
  }

  private collectDeclarations({ scope, headers, layout }: Scope): Declarations {
    const nodes = scope.namedChildren.filter(
      (node) => ![FUNCTION, CONSTRUCTOR, CLASS, "comment"].includes(node.type) && !memberAnnotation(node),
    );
    const symbols: DeclarationSymbols[] = [
      ...headers.map((source) => ({ source, uses: [] })),
      ...nodes.map(
        (node): DeclarationSymbols => ({
          source: layout.declarationSource(node, scope),
          binding: ["variable_statement", "const_statement"].includes(node.type)
            ? node.childForFieldName("name")?.text
            : undefined,
          uses: node.descendantsOfType("identifier").map((identifier) => identifier.text),
        }),
      ),
    ];
    return {
      symbols,
      sources: symbols.map((declaration) => declaration.source),
      references: nodes.flatMap((node) => layout.facts(node).references),
    };
  }

  private visitNestedClass(node: Node, parent: Scope): void {
    const name = node.childForFieldName("name")?.text;
    const body = node.childForFieldName("body");
    if (!name || !body) return;
    this.visitScope({
      ...parent,
      scope: body,
      definition: node,
      owner: `${parent.owner}.${name}`,
      headers: [node.text.slice(0, body.startIndex - node.startIndex).trimEnd()],
    });
  }

  private collectMethod(node: Node, scope: Scope, declarations: Declarations): void {
    const name = node.type === CONSTRUCTOR ? "_init" : node.childForFieldName("name")?.text;
    if (!name) return;
    const { path, owner, layout, targets } = scope;
    const method = {
      ...this.target(node, { path, owner, layout, group: "methods", name, parent: scope.scope }),
      declarations: declarations.sources,
      references: [...new Set([...layout.facts(node).references, ...declarations.references])],
    };
    targets.push(method);
    if (name.startsWith("test_")) targets.push({ ...method, group: "tests", id: `tests:${path}:${owner}.${name}` });
  }

  private target(node: Node, options: TargetOptions): SourceTarget {
    const { path, owner, layout, group, name, parent } = options;
    const { start, comments: leading } = layout.leadingContext(node, parent);
    const body = node.text.trimEnd();
    const endLine = node.startPosition.row + body.split("\n").length;
    const facts = layout.facts(node);
    return {
      id: `${group}:${path}:${owner}.${name}`,
      group,
      path,
      owner,
      name,
      line: start.startPosition.row + ONE_BASED_LINE,
      endLine,
      source: layout.lines(start.startPosition.row, endLine).trimEnd(),
      comments: [...leading, ...facts.comments].join("\n"),
      strings: facts.strings,
      declarations: [],
      references: facts.references,
      calls: facts.calls,
    };
  }
}
