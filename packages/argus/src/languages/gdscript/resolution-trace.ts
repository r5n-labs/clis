import type { Environment, IndexedClass } from "./reference-index";
import type { MethodSymbols } from "./symbols";

export type ScopeCheck = Readonly<{ kind: "scope"; path: string; origin: string; contract: boolean; within: boolean }>;
export type ResolutionEffect =
  | Readonly<{ kind: "class"; owner: IndexedClass }>
  | Readonly<{ kind: "binding"; owner: IndexedClass; name: string }>
  | Readonly<{ kind: "data"; path: string; source: string; merge: boolean }>
  | Readonly<{ kind: "unresolved"; path: string; note: string }>
  | Readonly<{ kind: "method"; owner: IndexedClass; method: MethodSymbols }>
  | Readonly<{ kind: "scene"; owner: IndexedClass }>;
export type ResolutionTrace = readonly (ResolutionEffect | ScopeCheck)[];

export class TraceRecorder {
  readonly trace: (ResolutionEffect | ScopeCheck)[] = [];
  private readonly effects = new Map<unknown, Set<unknown>>();
  private readonly data = new Map<string, ResolutionEffect>();
  private lastCheck?: ScopeCheck;

  effect(effect: ResolutionEffect): void {
    if (this.repeats(effect)) return;
    this.trace.push(effect);
  }

  check(check: ScopeCheck): void {
    if (check.path === check.origin) {
      if (this.first("scope", check.path)) this.trace.push(check);
      return;
    }
    const last = this.lastCheck;
    if (
      last?.path === check.path &&
      last.origin === check.origin &&
      last.contract === check.contract &&
      last.within === check.within
    )
      return;
    this.lastCheck = check;
    this.trace.push(check);
  }

  private repeats(effect: ResolutionEffect): boolean {
    switch (effect.kind) {
      case "class":
      case "scene":
        return !this.first(effect.kind, effect.owner);
      case "method":
        return !this.first(effect.owner, effect.method);
      case "binding":
        return !this.first(effect.owner, effect.name);
      case "unresolved":
        return !this.first(`unresolved:${effect.path}`, effect.note);
      case "data": {
        const last = this.data.get(effect.path);
        if (last?.kind === "data" && last.source === effect.source && last.merge === effect.merge) return true;
        this.data.set(effect.path, effect);
        return false;
      }
    }
  }

  private first(group: unknown, value: unknown): boolean {
    const seen = this.effects.get(group);
    if (!seen) {
      this.effects.set(group, new Set([value]));
      return true;
    }
    if (seen.has(value)) return false;
    seen.add(value);
    return true;
  }
}

export class ResolutionTraces {
  private readonly traces = new Map<MethodSymbols | IndexedClass, Map<number, ResolutionTrace>>();

  get(environment: Environment, remainingDepth: number): ResolutionTrace | undefined {
    return this.traces.get(environment.method ?? environment.owner)?.get(remainingDepth);
  }

  set(environment: Environment, remainingDepth: number, trace: ResolutionTrace): void {
    const key = environment.method ?? environment.owner;
    const traces = this.traces.get(key);
    if (traces) traces.set(remainingDepth, trace);
    else this.traces.set(key, new Map([[remainingDepth, trace]]));
  }
}
