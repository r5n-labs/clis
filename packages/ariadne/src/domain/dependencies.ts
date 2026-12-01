export type DependsOf = (id: string) => readonly string[];

export function cycleThrough(start: string, dependsOf: DependsOf): string[] | null {
  const visited = new Set<string>();
  const walk = (id: string, path: readonly string[]): string[] | null => {
    for (const dependency of dependsOf(id)) {
      if (dependency === start) return [...path, start];
      if (visited.has(dependency)) continue;
      visited.add(dependency);
      const found = walk(dependency, [...path, dependency]);
      if (found) return found;
    }
    return null;
  };
  return walk(start, [start]);
}

export function cycleProblem(cycle: readonly string[]): string {
  return `depends forms a cycle: ${cycle.join(" -> ")}`;
}
