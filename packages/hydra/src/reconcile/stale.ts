import type { GitHubConnection } from "../github";
import { isBlocked, isStale, type RecordedRow } from "./compare";
import { deleteStaleRunner, hasRunnerFile, type ScopeComparison, type StaleOutcome } from "./fleet";

export type StaleRegistration = { row: RecordedRow; scope: ScopeComparison };

export type ReconcileOutcome = StaleOutcome | "returned";

export function staleRegistrations(scopes: readonly ScopeComparison[]): StaleRegistration[] {
  return scopes.flatMap((scope) => scope.rows.filter(isStale).map((row) => ({ row, scope })));
}

export function anyBlocked(scopes: readonly ScopeComparison[]): boolean {
  return scopes.some((scope) => scope.rows.some(isBlocked));
}

export async function deleteStaleRegistration(
  github: GitHubConnection,
  { row, scope }: StaleRegistration,
): Promise<ReconcileOutcome> {
  return hasRunnerFile(row.local) ? "returned" : deleteStaleRunner(github, scope.target, row.github);
}
