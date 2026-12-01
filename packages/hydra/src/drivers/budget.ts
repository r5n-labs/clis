export class BudgetUnavailableError extends Error {
  readonly _tag = "BudgetUnavailableError";

  constructor(
    readonly operation: string,
    readonly target: string,
    detail: string,
  ) {
    super(`Could not ${operation} ${target}: ${detail}`);
    this.name = "BudgetUnavailableError";
  }
}
