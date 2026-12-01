import { describeExpression } from "./expression-text";
import { localBinding } from "./lexical-bindings";
import {
  classesNamed,
  type Environment,
  type IndexedClass,
  type Lookup,
  type Member,
  ownMember,
  type ReferenceIndex,
  type ResolvedValue,
  scriptClass,
} from "./reference-index";
import { type ResolutionEffect, TraceRecorder } from "./resolution-trace";
import type { SourceExpression, SourceName } from "./symbols";

const DEFAULT_REFERENCE_DEPTH = 1;

type DepthChange = readonly [path: string, depth: number | undefined];

export class ReferenceResolver {
  private readonly depths = new Map<string, number>();
  private readonly limit: number;
  private recorder?: TraceRecorder;
  private changes?: DepthChange[];

  constructor(
    private readonly index: ReferenceIndex,
    private readonly apply: (effect: ResolutionEffect) => void,
    scope: { path: string; depth?: number },
  ) {
    this.limit = scope.depth ?? DEFAULT_REFERENCE_DEPTH;
    this.depths.set(scope.path, 0);
  }

  effect(effect: ResolutionEffect): void {
    this.recorder?.effect(effect);
    this.apply(effect);
  }

  follow(environment: Environment, resolve: () => void): void {
    if (this.replay(environment)) return;
    const remainingDepth = this.remainingDepth(environment);
    const recorder = new TraceRecorder();
    this.recorder = recorder;
    try {
      resolve();
    } finally {
      this.recorder = undefined;
    }
    this.index.traces.set(environment, remainingDepth, recorder.trace);
  }

  private replay(environment: Environment): boolean {
    const trace = this.index.traces.get(environment, this.remainingDepth(environment));
    if (!trace) return false;
    const changes: DepthChange[] = [];
    this.changes = changes;
    try {
      for (const step of trace) {
        if (step.kind !== "scope") {
          this.apply(step);
          continue;
        }
        if (this.withinScope(step.path, step) === step.within) continue;
        for (const [path, depth] of changes.reverse()) {
          if (depth === undefined) this.depths.delete(path);
          else this.depths.set(path, depth);
        }
        return false;
      }
      return true;
    } finally {
      this.changes = undefined;
    }
  }

  private remainingDepth(environment: Environment): number {
    return this.limit - (this.depths.get(environment.owner.file.path) ?? 0);
  }

  resolve(expression: SourceExpression, environment: Environment, lookup: Lookup): ResolvedValue | undefined {
    switch (expression.kind) {
      case "unknown":
        return undefined;
      case "value":
        return { kind: "data" };
      case "path":
        return this.resolvePath(expression.path, lookup);
      default:
        return this.resolveReference(expression, environment, lookup);
    }
  }

  private resolveReference(
    expression: Extract<SourceExpression, { kind: "name" | "member" | "call" }>,
    environment: Environment,
    lookup: Lookup,
  ): ResolvedValue | undefined {
    const key = `${environment.owner.file.path}:${environment.owner.symbols.owner}:${environment.method?.name}:${JSON.stringify(expression)}`;
    if (lookup.visited.has(key)) return undefined;
    const next = { ...lookup, visited: new Set(lookup.visited).add(key) };
    switch (expression.kind) {
      case "name":
        return this.resolveName(expression, environment, next);
      case "member": {
        const receiver = this.resolve(expression.receiver, environment, next);
        if (receiver?.kind === "scene" && expression.name === "instantiate") {
          const owner = scriptClass(this.index, this.index.runtime.resource(receiver.reference)?.script);
          return owner ? { kind: "constructor", owner } : undefined;
        }
        if (receiver?.kind !== "class") return undefined;
        if (expression.name === "new") return { kind: "constructor", owner: receiver.owner };
        return this.resolveMember(receiver.owner, expression.name, next);
      }
      case "call":
        return this.resolveCall(expression, environment, next);
    }
  }

  private resolveName(expression: SourceName, environment: Environment, lookup: Lookup): ResolvedValue | undefined {
    const { name } = expression;
    if (name === "self") return { kind: "class", owner: environment.owner };
    if (name === "super") return this.baseClass(environment.owner, lookup);
    const local = localBinding(expression, environment.method?.bindings ?? []);
    if (local) return this.resolve(local.value, environment, lookup);
    const member = this.findMember(environment.owner, name, lookup);
    if (member) return this.resolveFoundMember(member, environment.owner, lookup);
    const singleton = this.index.runtime.singleton(name);
    if (singleton) {
      const { path, source } = singleton.evidence;
      this.effect({ kind: "data", path, source, merge: true });
      return this.resolvePath(singleton.reference, lookup);
    }
    const nested = classesNamed(this.index, environment.owner.file.path, `${environment.owner.symbols.owner}.${name}`);
    const candidates = nested.length ? nested : (this.index.globals.get(name) ?? []);
    const candidate = candidates.length === 1 ? candidates[0] : undefined;
    if (!candidate || !this.withinScope(candidate.file.path, lookup)) return undefined;
    this.effect({ kind: "class", owner: candidate });
    return { kind: "class", owner: candidate };
  }

  private resolveMember(owner: IndexedClass, name: string, lookup: Lookup): ResolvedValue | undefined {
    const nested = classesNamed(this.index, owner.file.path, `${owner.symbols.owner}.${name}`)[0];
    if (nested) {
      this.effect({ kind: "class", owner: nested });
      return { kind: "class", owner: nested };
    }
    const member = this.findMember(owner, name, lookup);
    return member ? this.resolveFoundMember(member, owner, lookup) : undefined;
  }

  private resolveFoundMember(member: Member, owner: IndexedClass, lookup: Lookup): ResolvedValue | undefined {
    this.effect({ kind: "class", owner: member.owner });
    if (member.method) return { kind: "method", owner: member.owner, method: member.method };
    if (member.binding) {
      const lookupFromOwner = member.owner === owner ? lookup : { ...lookup, origin: member.owner.file.path };
      this.effect({ kind: "binding", owner: member.owner, name: member.binding.name });
      if (
        member.binding.initialiser &&
        !this.resolve(member.binding.initialiser, { owner: member.owner }, lookupFromOwner)
      )
        this.effect({
          kind: "unresolved",
          path: member.owner.file.path,
          note: describeExpression(member.binding.initialiser),
        });
      return this.resolve(member.binding.value, { owner: member.owner }, lookupFromOwner);
    }
    return undefined;
  }

  findMember(owner: IndexedClass, name: string, lookup: Lookup): Member | undefined {
    if (!this.withinScope(owner.file.path, lookup)) return undefined;
    const key = `member:${owner.file.path}:${owner.symbols.owner}:${name}`;
    if (lookup.visited.has(key)) return undefined;
    const next = { ...lookup, visited: new Set(lookup.visited).add(key) };
    const own = ownMember(this.index, owner, name);
    if (own) return own;
    const base = this.baseClass(owner, next);
    return base?.kind === "class" ? this.findMember(base.owner, name, { ...next, contract: true }) : undefined;
  }

  baseClass(owner: IndexedClass, lookup: Lookup): ResolvedValue | undefined {
    if (!owner.symbols.base) return undefined;
    const base = this.resolve(owner.symbols.base, { owner }, { ...lookup, contract: true });
    return base?.kind === "class" ? base : undefined;
  }

  private resolveCall(
    call: Extract<SourceExpression, { kind: "call" }>,
    environment: Environment,
    lookup: Lookup,
  ): ResolvedValue | undefined {
    const callable = this.resolve(call.callee, environment, lookup);
    if (!callable) {
      const receiver = this.nodeReceiver(call.callee, environment, lookup);
      const argument = call.arguments?.[0];
      if (receiver && argument?.kind === "value" && argument.text) {
        const node = this.index.runtime.node(receiver.file.path, argument.text);
        if (node) {
          for (const { path, source } of node.evidence) this.effect({ kind: "data", path, source, merge: false });
          return this.resolvePath(node.reference, lookup);
        }
      }
    }
    if (callable?.kind === "constructor") {
      const initialiser = this.findMember(callable.owner, "_init", lookup);
      if (initialiser?.method) this.effect({ kind: "method", owner: initialiser.owner, method: initialiser.method });
      return { kind: "class", owner: callable.owner };
    }
    if (callable?.kind !== "method") return undefined;
    this.effect({ kind: "method", owner: callable.owner, method: callable.method });
    if (!callable.method.returnType) return { kind: "data" };
    return this.resolve(callable.method.returnType, { owner: callable.owner }, lookup) ?? { kind: "data" };
  }

  private nodeReceiver(
    expression: SourceExpression,
    environment: Environment,
    lookup: Lookup,
  ): IndexedClass | undefined {
    if (expression.kind !== "name" && expression.kind !== "member") return undefined;
    if (!["get_node", "get_node_or_null"].includes(expression.name)) return undefined;
    if (expression.kind === "name" && localBinding(expression, environment.method?.bindings ?? [])) return undefined;
    const receiver =
      expression.kind === "name"
        ? { kind: "class" as const, owner: environment.owner }
        : this.resolve(expression.receiver, environment, lookup);
    if (receiver?.kind !== "class" || this.findMember(receiver.owner, expression.name, lookup)) return undefined;
    return receiver.owner;
  }

  private resolvePath(reference: string, lookup: Lookup): ResolvedValue | undefined {
    const resource = this.index.runtime.resource(reference);
    const file = resource ? this.index.project.files.get(resource.path) : undefined;
    if (!file || !this.withinScope(file.path, lookup)) return undefined;
    const owner = scriptClass(this.index, file.path);
    if (owner) {
      this.effect({ kind: "class", owner });
      return { kind: "class", owner };
    }
    this.effect({ kind: "data", path: file.path, source: file.source, merge: false });
    const script = resource?.script;
    const scriptOwner = scriptClass(this.index, script);
    if (scriptOwner && this.withinScope(scriptOwner.file.path, lookup)) {
      this.effect({ kind: "class", owner: scriptOwner });
      this.effect({ kind: "scene", owner: scriptOwner });
    }
    if (resource?.kind === "scene") return { kind: "scene", reference };
    if (resource?.kind === "resource" && scriptOwner) return { kind: "class", owner: scriptOwner };
    return { kind: "data" };
  }

  private withinScope(path: string, { origin, contract = false }: Pick<Lookup, "origin" | "contract">): boolean {
    const originDepth = this.depths.get(origin) ?? 0;
    const depth = path === origin || contract ? originDepth : originDepth + 1;
    const within = contract || depth <= this.limit;
    this.recorder?.check({ kind: "scope", path, origin, contract, within });
    if (!within) return false;
    const known = this.depths.get(path);
    if (known !== undefined && known <= depth) return true;
    this.changes?.push([path, known]);
    this.depths.set(path, depth);
    return true;
  }
}
