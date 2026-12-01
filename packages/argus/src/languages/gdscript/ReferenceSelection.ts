import type { ReferenceOptions } from "../../analysis/contracts";
import type { SourceTarget } from "../../domain/source-target";
import { describeExpression } from "./expression-text";
import { localBinding } from "./lexical-bindings";
import { ReferenceEvidence } from "./ReferenceEvidence";
import { ReferenceResolver } from "./ReferenceResolver";
import type { Environment, IndexedClass, ReferenceIndex } from "./reference-index";
import type { ResolutionEffect } from "./resolution-trace";
import type { MethodSymbols, SourceExpression } from "./symbols";

const TEST_FIXTURES = new Set(["setup", "teardown", "before_each", "after_each", "before_all", "after_all"]);

export class ReferenceSelection {
  private readonly evidence: ReferenceEvidence;
  private readonly resolver: ReferenceResolver;
  private queue: Environment[] = [];
  private candidateOwners = new Map<IndexedClass, string>();
  private origin?: IndexedClass;

  constructor(
    private readonly index: ReferenceIndex,
    private readonly owner: IndexedClass,
    private readonly target: SourceTarget,
    private readonly options: ReferenceOptions,
  ) {
    this.evidence = new ReferenceEvidence(index, owner, target, options);
    this.resolver = new ReferenceResolver(index, (effect) => this.apply(effect), {
      path: target.path,
      depth: options.depth,
    });
  }

  directCalls(method: MethodSymbols): Set<string> {
    const calls = new Set<string>();
    for (const operation of method.operations) {
      if (operation.kind !== "call") continue;
      const value = this.resolver.resolve(
        operation.callee,
        { owner: this.owner, method },
        { visited: new Set(), origin: this.owner.file.path },
      );
      if (value?.kind === "method")
        calls.add(`${value.owner.file.path}:${value.owner.symbols.owner}:${value.method.name}`);
    }
    return calls;
  }

  build() {
    this.evidence.includeClass(this.owner);
    const isMethod = this.target.group === "methods" || this.target.group === "tests";
    const roots = isMethod
      ? this.owner.symbols.methods.filter((method) => method.name === this.target.name)
      : this.owner.symbols.methods;
    for (const method of roots) {
      this.includeMethod(this.owner, method);
      this.includeContract(method.name);
    }
    if (this.options.fixtures) this.includeFixtures();
    if (!isMethod) this.includeNestedClasses();
    this.followQueue();
    const visited = this.queue.length;
    if (this.options.fixtures) this.includeReceiverCandidates(roots);
    this.followQueue(visited);
    return this.evidence.build(isMethod);
  }

  private followQueue(start = 0): void {
    for (let index = start; index < this.queue.length; index++) {
      const environment = this.queue[index];
      if (environment) this.followOperations(environment);
    }
  }

  private includeFixtures(): void {
    for (const name of TEST_FIXTURES) {
      const fixture = this.resolver.findMember(this.owner, name, {
        visited: new Set(),
        origin: this.owner.file.path,
        contract: true,
      });
      if (!fixture?.method) continue;
      const method = fixture.method;
      this.includeMethod(fixture.owner, method, false);
      for (const binding of fixture.owner.symbols.bindings) {
        if (
          binding.value.kind !== "path" ||
          !method.uses.some((use) => use.name === binding.name && !localBinding(use, method.bindings))
        )
          continue;
        const resolved = this.resolver.resolve(
          binding.value,
          { owner: fixture.owner },
          { visited: new Set(), origin: fixture.owner.file.path },
        );
        if (resolved?.kind === "class") this.candidateOwners.set(resolved.owner, "Fixture script");
      }
    }
  }

  private includeNestedClasses(): void {
    this.queue.push({ owner: this.owner });
    const nestedClasses = this.index.classes.filter(
      (entry) => entry.file === this.owner.file && entry.symbols.owner.startsWith(`${this.owner.symbols.owner}.`),
    );
    for (const nested of nestedClasses) {
      this.queue.push({ owner: nested });
      for (const method of nested.symbols.methods) this.includeMethod(nested, method);
    }
  }

  private includeContract(name: string): void {
    const lookup = { visited: new Set<string>(), origin: this.owner.file.path, contract: true };
    const base = this.resolver.baseClass(this.owner, lookup);
    if (base?.kind !== "class") {
      if (this.owner.symbols.base)
        this.evidence.recordUnresolved(this.owner.file.path, describeExpression(this.owner.symbols.base));
      return;
    }
    const member = this.resolver.findMember(base.owner, name, lookup);
    if (member?.method) this.includeMethod(member.owner, member.method);
  }

  private includeReceiverCandidates(methods: MethodSymbols[]): void {
    this.origin = this.owner;
    for (const method of methods) {
      for (const operation of method.operations) {
        const member = operation.kind === "call" ? operation.callee : operation;
        if (member.kind !== "member") continue;
        const resolved = this.resolver.resolve(
          member,
          { owner: this.owner, method },
          { visited: new Set(), origin: this.owner.file.path },
        );
        if (resolved) continue;
        for (const [owner, source] of this.candidateOwners) {
          const candidate = owner.symbols.methods.find((entry) => entry.name === member.name);
          if (!candidate) continue;
          this.includeMethod(owner, candidate);
          this.evidence.recordUnresolved(
            this.owner.file.path,
            `${source} candidate for ${describeExpression(member)}: ${owner.file.path}.${candidate.name}; receiver identity is not established by static analysis`,
          );
        }
      }
    }
  }

  private followOperations(environment: Environment): void {
    this.origin = environment.owner;
    this.resolver.follow(environment, () => this.resolveOperations(environment));
  }

  private resolveOperations(environment: Environment): void {
    const { owner, method } = environment;
    const { path } = owner.file;
    const bindings: SourceExpression[] = (method?.uses ?? []).filter(
      (name) =>
        !localBinding(name, method?.bindings ?? []) &&
        this.resolver.findMember(owner, name.name, { visited: new Set(), origin: path }),
    );
    for (const operation of [...(method?.operations ?? owner.symbols.operations), ...bindings]) {
      const value = this.resolver.resolve(operation, environment, { visited: new Set(), origin: path });
      if (value?.kind === "method") this.resolver.effect({ kind: "method", owner: value.owner, method: value.method });
      if (!value) this.resolver.effect({ kind: "unresolved", path, note: describeExpression(operation) });
    }
  }

  private apply(effect: ResolutionEffect): void {
    switch (effect.kind) {
      case "class":
        this.evidence.includeClass(effect.owner);
        break;
      case "binding":
        this.evidence.includeBinding(effect.owner, effect.name);
        break;
      case "data":
        this.evidence.addData(effect.path, effect.source, effect.merge);
        break;
      case "unresolved":
        this.evidence.recordUnresolved(effect.path, effect.note);
        break;
      case "method":
        this.includeMethod(effect.owner, effect.method);
        break;
      case "scene":
        this.candidateOwners.set(effect.owner, "Scene");
    }
  }

  private includeMethod(owner: IndexedClass, method: MethodSymbols, follow = true): void {
    const added = this.evidence.includeMethod(owner, method, !this.origin || this.origin === this.owner);
    if (added && follow) this.queue.push({ owner, method });
  }
}
