export const RUN_VARIABLE = "ARI_RUN";

export function insideRun(environment: NodeJS.ProcessEnv = process.env): boolean {
  return (environment[RUN_VARIABLE] ?? "").length > 0;
}
