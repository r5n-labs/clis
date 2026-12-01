import { basename } from "node:path";
import type { Node } from "web-tree-sitter";
import type { SourceTarget } from "../../domain/source-target";
import { type CommentIndex, commentIndex } from "./comments";
import { collectExports, collectImports } from "./module-symbols";
import { SourceFacts, type UseFact } from "./source-facts";
import {
  type Binding,
  bind,
  bindDeclaration,
  type Expression,
  lookup,
  type ModuleSymbols,
  type Scope,
  type Unit,
  type Use,
} from "./symbols";
import { FUNCTIONS, literal, patternNames, unwrapValue, valueWrapper } from "./syntax";
import { type TestCallback, testCallback } from "./test-invocations";
import type { TestConvention } from "./testing";

const DECLARATIONS = new Set([
  "interface_declaration",
  "type_alias_declaration",
  "enum_declaration",
  "function_signature",
  "method_signature",
  "abstract_method_signature",
]);
const CLASS_NODES = new Set(["class_declaration", "abstract_class_declaration", "class"]);
const VARIABLE_NODES = new Set(["variable_declarator", "public_field_definition"]);
const MODULE_NODES = new Set(["internal_module", "module"]);
const OVERLOAD_SIGNATURES = new Set(["function_signature", "method_signature", "abstract_method_signature"]);
const NAMED_DECLARATIONS = new Set([
  "function_declaration",
  "generator_function_declaration",
  "class_declaration",
  "abstract_class_declaration",
  "method_definition",
]);
const BLOCK_SCOPES = new Set(["statement_block", "switch_body", "for_statement", "for_in_statement", "catch_clause"]);
const NAME_RESERVING = new Set(["program", "statement_block", "class_body"]);
const FIRST_OCCURRENCE = 1;
const VAR = "var";

export class TypeScriptExtractor {
  private readonly module: ModuleSymbols;
  private readonly nodes = new Map<Unit, Node>();
  private readonly decorators = new Map<Unit, readonly Node[]>();
  private readonly scopes = new Map<number, Scope>();
  private readonly callbacks = new Map<number, TestCallback>();
  private readonly names = new Map<string, number>();
  private readonly ids = new Set<string>();
  private readonly objects = new Map<number, Unit>();
  private readonly namedUses = new Map<Scope, Map<Expression, Use>>();
  private readonly comments: CommentIndex = commentIndex();
  private readonly facts: SourceFacts;
  private members?: ReadonlyMap<string, readonly Binding[]>;
  private declarations?: ReadonlyMap<Scope, readonly Unit[]>;

  constructor(
    private readonly root: Node,
    private readonly path: string,
    private readonly source: string,
    private readonly conventions: readonly TestConvention[],
  ) {
    this.facts = new SourceFacts(root, source);
    this.module = {
      path,
      scope: { name: basename(path), bindings: new Map(), declarationBoundary: true },
      units: [],
      exports: [],
      stars: [],
      targets: [],
    };
  }

  extract(): ModuleSymbols {
    const { root } = this;
    const create = (node: Node, name: string, kind: Unit["kind"] = "import") =>
      this.unit(node, name, kind, this.module.scope);
    collectImports(root, this.module, create);
    this.hoistVariables(root, this.module.scope);
    this.visit(root, this.module.scope);
    collectExports(root, this.module, create);
    this.markAssignments();
    for (const [unit, node] of this.nodes) this.collectUses(unit, [...(this.decorators.get(unit) ?? []), node]);
    for (const unit of this.module.units) this.collectTarget(unit);
    const execution: Unit = {
      id: this.path,
      name: basename(this.path),
      kind: "declaration",
      scope: this.module.scope,
      source: this.source,
      header: "",
      comments: "",
      documentation: "",
      line: 1,
      endLine: this.source.split("\n").length,
      start: 0,
      end: this.source.length,
      uses: [],
      bases: [],
    };
    const units = [...this.module.units].sort((a, b) => a.start - b.start);
    let next = 0;
    let coveredUntil = -1;
    const uncovered: Node[] = [];
    for (const child of root.namedChildren) {
      const { startIndex, endIndex } = child;
      for (; next < units.length && (units[next]?.start ?? Number.POSITIVE_INFINITY) <= startIndex; next++)
        coveredUntil = Math.max(coveredUntil, units[next]?.end ?? coveredUntil);
      if (coveredUntil < endIndex && child.type !== "import_statement") uncovered.push(child);
    }
    this.collectUses(execution, uncovered);
    this.module.execution = execution;
    this.module.targets.push(this.target(execution, "files"));
    return this.module;
  }

  private visit(node: Node, parent: Scope, container?: string): void {
    this.scopes.set(node.id, parent);
    if (node.childCount === 0) return;
    const { type } = node;
    if (type === "import_statement") return;
    if (CLASS_NODES.has(type)) {
      this.visitClass(node, parent);
      return;
    }
    if (FUNCTIONS.has(type)) {
      this.visitFunction(node, parent);
      return;
    }
    if (VARIABLE_NODES.has(type)) {
      this.visitVariable(node, parent);
      return;
    }
    if (type === "object") {
      this.visitObject(node, parent);
      return;
    }
    if (DECLARATIONS.has(type)) {
      const name = node.childForFieldName("name")?.text;
      if (name)
        bindDeclaration(parent, {
          name,
          unit: this.unit(node, name, "declaration", parent),
          overloadSignature: OVERLOAD_SIGNATURES.has(type),
        });
      this.visitType(node, parent);
      return;
    }
    if (node.childForFieldName("type_parameters")) {
      this.visitType(node, parent);
      return;
    }
    if (type === "call_expression") {
      const found = testCallback(node, parent, this.path, this.conventions);
      if (found) this.callbacks.set(found.callback.id, found.metadata);
    }
    const staticBlock = type === "class_static_block";
    const moduleBoundary = MODULE_NODES.has(type);
    const declarationBody =
      type === "statement_block" && !!container && (FUNCTIONS.has(container) || MODULE_NODES.has(container));
    const scope: Scope =
      staticBlock || moduleBoundary || (!declarationBody && BLOCK_SCOPES.has(type))
        ? {
            name: moduleBoundary ? `${parent.name}.${node.childForFieldName("name")?.text}` : parent.name,
            parent,
            bindings: new Map(),
            declarationBoundary: staticBlock || moduleBoundary,
          }
        : parent;
    this.scopes.set(node.id, scope);
    if (staticBlock || moduleBoundary) this.hoistVariables(node, scope);
    if (type === "for_in_statement" && node.childForFieldName("kind")) {
      const declaration = node.childForFieldName("kind")?.text === "var" ? this.variableScope(scope) : scope;
      for (const name of patternNames(node.childForFieldName("left"))) bind(declaration, { name });
    }
    const children = node.namedChildren;
    if (NAME_RESERVING.has(type)) this.reserveNames(node, scope);
    if (type === "switch_body") for (const clause of children) this.reserveNames(clause, scope);
    if (type === "catch_clause")
      for (const name of patternNames(node.childForFieldName("parameter"))) bind(scope, { name });
    for (const child of children) this.visit(child, scope, type);
  }

  private reserveNames(node: Node, scope: Scope): void {
    for (const child of node.namedChildren) {
      const declaration = child.type === "export_statement" ? child.childForFieldName("declaration") : child;
      if (!declaration) continue;
      const declared = declaration.type;
      if (declared === "variable_declaration") continue;
      const variables = declared === "lexical_declaration" ? declaration.namedChildren : [declaration];
      for (const variable of variables) {
        const type = variable.type;
        if (!VARIABLE_NODES.has(type) && !FUNCTIONS.has(type) && !CLASS_NODES.has(type) && !DECLARATIONS.has(type))
          continue;
        for (const name of patternNames(variable.childForFieldName("name")))
          if (!scope.bindings.has(name)) bindDeclaration(scope, { name, reserved: true });
      }
    }
  }

  private hoistVariables(node: Node, scope: Scope): void {
    if (this.source.slice(node.startIndex, node.endIndex).includes(VAR)) this.reserveVariables(node, scope);
  }

  private reserveVariables(node: Node, scope: Scope): void {
    for (const child of node.namedChildren) {
      if (child.childCount === 0) continue;
      const type = child.type;
      if (FUNCTIONS.has(type) || CLASS_NODES.has(type) || MODULE_NODES.has(type) || type === "class_static_block")
        continue;
      if (type === "variable_declaration") {
        for (const variable of child.namedChildren)
          for (const name of patternNames(variable.childForFieldName("name")))
            if (!scope.bindings.has(name)) bind(scope, { name, reserved: true });
      }
      if (type === "for_in_statement" && child.childForFieldName("kind")?.text === "var")
        for (const name of patternNames(child.childForFieldName("left")))
          if (!scope.bindings.has(name)) bind(scope, { name, reserved: true });
      this.reserveVariables(child, scope);
    }
  }

  private declarationScope(node: Node, scope: Scope): Scope {
    const declaration = valueWrapper(node).parent;
    const variable = node.type === "variable_declarator" ? node : declaration;
    if (variable?.type !== "variable_declarator" || variable.parent?.type !== "variable_declaration") return scope;
    return this.variableScope(scope);
  }

  private variableScope(scope: Scope): Scope {
    let current = scope;
    while (!current.declarationBoundary && current.parent) current = current.parent;
    return current;
  }

  private visitClass(node: Node, parent: Scope): void {
    const name = this.bindingName(node) ?? node.childForFieldName("name")?.text ?? "default";
    const unit = this.unit(node, name, "class", parent);
    const scope: Scope = { name: `${parent.name}.${name}`, parent, owner: unit, thisOwner: unit, bindings: new Map() };
    unit.members = scope;
    this.bindTypeParameters(node, scope);
    if (this.bindingName(node) || NAMED_DECLARATIONS.has(node.type))
      bindDeclaration(this.declarationScope(node, parent), { name, unit, evaluationScope: parent });
    const internalName = node.childForFieldName("name")?.text;
    if (node.type === "class" && internalName) bind(scope, { name: internalName, unit });
    const heritage = node.namedChildren.find((child) => child.type === "class_heritage");
    unit.bases =
      heritage?.namedChildren.flatMap((clause) =>
        clause.namedChildren
          .filter((entry) => entry.type !== "type_arguments")
          .map((entry) => this.facts.expressions.read(entry)),
      ) ?? [];
    const header: Scope = { name: scope.name, parent, bindings: scope.bindings };
    for (const child of node.namedChildren) this.visit(child, child.type === "class_body" ? scope : header, node.type);
  }

  private visitFunction(node: Node, parent: Scope): void {
    const metadata = this.callbacks.get(node.id);
    const bindingName = this.bindingName(node) ?? node.childForFieldName("name")?.text;
    const accessor = node.children.find((child) => child.type === "get" || child.type === "set")?.type;
    const name = metadata?.title ?? (accessor ? `${accessor} ${bindingName}` : bindingName);
    const unit = name ? this.unit(metadata?.call ?? node, name, "function", parent) : undefined;
    if (unit) {
      unit.role = metadata?.role;
      const returnType = node.childForFieldName("return_type");
      unit.returnType = returnType ? this.facts.expressions.read(returnType) : undefined;
      if (bindingName && !metadata && (this.bindingName(node) || NAMED_DECLARATIONS.has(node.type)))
        bindDeclaration(this.declarationScope(node, parent), { name: bindingName, unit, evaluationScope: parent });
    }
    const scope: Scope = {
      name: unit ? `${parent.name}.${unit.name}` : parent.name,
      parent,
      owner: unit,
      bindings: new Map(),
      declarationBoundary: true,
      thisBoundary: node.type !== "arrow_function" && node.type !== "method_definition",
      thisOwner: node.type === "method_definition" ? parent.owner : undefined,
    };
    this.scopes.set(node.id, scope);
    this.bindTypeParameters(node, scope);
    if (unit) unit.returnScope = scope;
    const internalName = node.childForFieldName("name")?.text;
    if (unit && ["function_expression", "generator_function"].includes(node.type) && internalName)
      bind(scope, { name: internalName, unit });
    this.bindParameters(node, scope);
    const body = node.childForFieldName("body");
    const bodyScope: Scope = {
      name: scope.name,
      parent: scope,
      owner: unit,
      bindings: new Map(),
      declarationBoundary: true,
    };
    if (body) this.hoistVariables(body, bodyScope);
    for (const child of node.namedChildren) this.visit(child, child.id === body?.id ? bodyScope : scope, node.type);
  }

  private bindParameters(node: Node, scope: Scope): void {
    const parameters = node.childForFieldName("parameters");
    for (const parameter of parameters?.namedChildren ?? []) {
      const pattern = parameter.childForFieldName("pattern") ?? parameter.childForFieldName("name") ?? parameter;
      const type = parameter.childForFieldName("type");
      for (const name of patternNames(pattern)) {
        const binding = { name, type: type ? this.facts.expressions.read(type) : undefined };
        bind(scope, binding);
        if (
          scope.owner?.name === "constructor" &&
          scope.parent &&
          parameter.children.some((child) => child.type === "accessibility_modifier" || child.type === "readonly")
        )
          bindDeclaration(scope.parent, { ...binding, unit: scope.owner });
      }
    }
    const parameter = node.childForFieldName("parameter");
    if (parameter) for (const name of patternNames(parameter)) bind(scope, { name });
  }

  private visitVariable(node: Node, scope: Scope): void {
    const pattern = node.childForFieldName("name");
    const value = node.childForFieldName("value");
    const initializer = value ? unwrapValue(value) : undefined;
    if (value && initializer && (FUNCTIONS.has(initializer.type) || CLASS_NODES.has(initializer.type))) {
      this.visit(value, scope);
      return;
    }
    const names = patternNames(pattern);
    if (pattern?.type === "property_identifier" || pattern?.type === "private_property_identifier")
      names.push(pattern.text);
    const unit = names[0] ? this.unit(node, names.join(", "), "declaration", scope) : undefined;
    const type = node.childForFieldName("type");
    for (const name of names)
      bindDeclaration(this.declarationScope(node, scope), {
        name,
        unit,
        evaluationScope: scope,
        value: names.length === 1 && value ? this.facts.expressions.read(value) : undefined,
        type: names.length === 1 && type ? this.facts.expressions.read(type) : undefined,
      });
    if (initializer?.type === "object" && unit) this.objects.set(initializer.id, unit);
    for (const child of node.namedChildren) this.visit(child, scope, node.type);
  }

  private visitObject(node: Node, parent: Scope): void {
    const existing = this.objects.get(node.id);
    const name = this.bindingName(node);
    const unit = existing ?? this.unit(node, name ?? "<object>", "declaration", parent);
    if (!existing && name) bindDeclaration(parent, { name, unit });
    const scope: Scope = { name: `${parent.name}.${unit.name}`, parent, owner: unit, bindings: new Map() };
    unit.members = scope;
    this.scopes.set(node.id, scope);
    for (const child of node.namedChildren) this.visit(child, scope, node.type);
  }

  private bindingName(node: Node): string | undefined {
    const parent = valueWrapper(node).parent;
    if (parent && [...VARIABLE_NODES, "pair"].includes(parent.type)) {
      const name = parent.childForFieldName("name") ?? parent.childForFieldName("key");
      if (name && ["identifier", "property_identifier", "private_property_identifier", "string"].includes(name.type))
        return literal(name) ?? name.text;
    }
    if (
      !node.childForFieldName("name") &&
      parent?.type === "export_statement" &&
      parent.children.some((child) => child.type === "default")
    )
      return "default";
    return undefined;
  }

  private bindTypeParameters(node: Node, scope: Scope): void {
    for (const parameter of node.childForFieldName("type_parameters")?.namedChildren ?? []) {
      const name = parameter.childForFieldName("name")?.text;
      if (name) bind(scope, { name, typeParameter: true });
    }
  }

  private visitType(node: Node, parent: Scope): void {
    this.scopes.set(node.id, parent);
    if (node.childCount === 0) return;
    const scope: Scope = node.childForFieldName("type_parameters")
      ? { name: parent.name, parent, bindings: new Map() }
      : parent;
    this.bindTypeParameters(node, scope);
    this.scopes.set(node.id, scope);
    for (const child of node.namedChildren) this.visitType(child, scope);
  }

  private unit(node: Node, name: string, kind: Unit["kind"], scope: Scope): Unit {
    let wrapper = valueWrapper(node);
    let parent = wrapper.parent;
    const wrap = (next: Node) => {
      wrapper = next;
      parent = next.parent;
    };
    if (parent && (VARIABLE_NODES.has(parent.type) || parent.type === "pair")) wrap(parent);
    if (
      parent &&
      (parent.type === "lexical_declaration" || parent.type === "variable_declaration") &&
      parent.namedChildCount === 1
    )
      wrap(parent);
    if (parent?.type === "export_statement") wrap(parent);
    if (wrapper.type === "call_expression" && parent?.type === "expression_statement" && parent.namedChildCount === 1)
      wrap(parent);
    const decorators = this.comments.decorators(wrapper);
    const first = decorators[0] ?? wrapper;
    const key = `${kind}:${scope.name}.${name}`;
    let occurrence = (this.names.get(key) ?? 0) + FIRST_OCCURRENCE;
    let uniqueName = occurrence === FIRST_OCCURRENCE ? name : `${name} #${occurrence}`;
    while (this.ids.has(`${this.path}:${kind}:${scope.name}.${uniqueName}`)) {
      occurrence++;
      uniqueName = `${name} #${occurrence}`;
    }
    this.names.set(key, occurrence);
    const id = `${this.path}:${kind}:${scope.name}.${uniqueName}`;
    this.ids.add(id);
    const body = node.childForFieldName("body");
    const leading = this.comments.leadingComments(first);
    const trailing = this.comments.trailingComments(wrapper);
    const end = trailing.at(-1) ?? wrapper;
    const unit: Unit = {
      id,
      name: uniqueName,
      kind,
      scope,
      source: this.source.slice(first.startIndex, end.endIndex),
      header: this.source.slice(first.startIndex, body ? body.startIndex : wrapper.endIndex).trimEnd(),
      comments: [
        leading,
        ...[...decorators, wrapper].flatMap((entry) => this.facts.comments(entry)),
        ...trailing.map((entry) => entry.text),
      ]
        .filter(Boolean)
        .join("\n"),
      documentation: leading,
      line: first.startPosition.row + 1,
      endLine: end.endPosition.row + 1,
      start: first.startIndex,
      end: end.endIndex,
      uses: [],
      bases: [],
    };
    this.module.units.push(unit);
    this.nodes.set(unit, node);
    if (decorators.length) this.decorators.set(unit, decorators);
    return unit;
  }

  private markAssignments(): void {
    for (const assignment of this.facts.assignments) {
      const node = assignment.childForFieldName("left") ?? assignment.childForFieldName("argument");
      if (!node) continue;
      const scope = this.scopes.get(assignment.id) ?? this.module.scope;
      this.markAssignmentTarget(node, scope);
    }
  }

  private markAssignmentTarget(node: Node, scope: Scope): void {
    const value = this.facts.expressions.read(node);
    if (value.kind === "name") {
      for (const binding of lookup(scope, value.name) ?? []) binding.reassigned = true;
      return;
    }
    if (value.kind === "member" || node.type === "subscript_expression") {
      const members = this.memberBindings();
      const bindings = value.kind === "member" ? (members.get(value.name) ?? []) : [...members.values()].flat();
      for (const binding of bindings) binding.reassigned = true;
      return;
    }
    if (["assignment_pattern", "object_assignment_pattern", "pair_pattern"].includes(node.type)) {
      const target = node.childForFieldName(node.type === "pair_pattern" ? "value" : "left");
      if (target) this.markAssignmentTarget(target, scope);
      return;
    }
    if (node.type === "shorthand_property_identifier_pattern") {
      for (const binding of lookup(scope, node.text) ?? []) binding.reassigned = true;
      return;
    }
    if (
      ["object_pattern", "array_pattern", "rest_pattern", "parenthesized_expression", "non_null_expression"].includes(
        node.type,
      )
    )
      for (const child of node.namedChildren) this.markAssignmentTarget(child, scope);
  }

  private memberBindings(): ReadonlyMap<string, readonly Binding[]> {
    if (!this.members) {
      const members = new Map<string, Binding[]>();
      for (const unit of this.module.units)
        for (const [name, bindings] of unit.members?.bindings ?? []) {
          const known = members.get(name);
          if (known) known.push(...bindings);
          else members.set(name, [...bindings]);
        }
      this.members = members;
    }
    return this.members;
  }

  private collectUses(unit: Unit, nodes: readonly Node[]): void {
    if (unit.kind === "import") return;
    const uses = new Set<Use>();
    for (const node of nodes) for (const fact of this.facts.uses(node)) uses.add(this.use(fact, unit.scope));
    unit.uses = [...uses];
  }

  private use(fact: UseFact, fallback: Scope): Use {
    if (fact.shared) return fact.shared;
    const scope = this.scopes.get(fact.nodeId);
    const { expression, unresolved } = fact;
    if (!scope) return { expression, scope: fallback, unresolved };
    if (unresolved !== undefined) {
      fact.shared = { expression, scope, unresolved };
      return fact.shared;
    }
    const uses = this.usesIn(scope);
    fact.shared = uses.get(expression) ?? { expression, scope };
    uses.set(expression, fact.shared);
    return fact.shared;
  }

  private usesIn(scope: Scope): Map<Expression, Use> {
    const known = this.namedUses.get(scope);
    if (known) return known;
    const uses = new Map<Expression, Use>();
    this.namedUses.set(scope, uses);
    return uses;
  }

  private declarationsIn(scope: Scope | undefined): readonly Unit[] {
    if (!scope) return [];
    if (!this.declarations) {
      const declarations = new Map<Scope, Unit[]>();
      for (const unit of this.module.units) {
        if (unit.kind !== "declaration") continue;
        const known = declarations.get(unit.scope);
        if (known) known.push(unit);
        else declarations.set(unit.scope, [unit]);
      }
      this.declarations = declarations;
    }
    return this.declarations.get(scope) ?? [];
  }

  private collectTarget(unit: Unit): void {
    if (unit.kind !== "class" && (unit.kind !== "function" || unit.role === "fixture" || unit.role === "suite")) return;
    const target = this.target(unit, unit.kind === "class" ? "classes" : "methods");
    unit.target = target;
    this.module.targets.push(target);
    if (unit.role === "test") this.module.targets.push({ ...target, group: "tests", id: `tests:${unit.id}` });
  }

  private target(unit: Unit, group: SourceTarget["group"]): SourceTarget {
    const node = this.nodes.get(unit);
    return {
      id: `${group}:${unit.id}`,
      group,
      path: this.path,
      owner: unit.scope.name,
      name: unit.name,
      line: unit.line,
      endLine: unit.endLine,
      source: unit.source,
      comments: unit.comments,
      leadingComments: unit.documentation,
      documentation: unit.scope.owner?.kind === "class" ? unit.scope.owner.documentation : undefined,
      declarations:
        unit.kind === "class" ? [unit.header, ...this.declarationsIn(unit.members).map((entry) => entry.source)] : [],
      references: node ? this.facts.references(node) : [],
      calls: node ? this.facts.calls(node) : [],
      strings: node ? this.facts.strings(node) : [],
    };
  }
}
