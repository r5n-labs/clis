import { args, confirm, UsageError } from "@r5n/cli-core";

export type ConsentArgs = { dryRun: boolean; yes: boolean };

export const consentArgs = args({
  dryRun: { alias: "n", default: false, description: "List what would change, change nothing", type: "boolean" },
  yes: { alias: "y", default: false, description: "Go ahead without a confirmation prompt", type: "boolean" },
});

const CONSENT_HINT = "Pass --yes to go ahead, or --dry-run to only list what it would do";

export function checkConsentArgs(values: ConsentArgs): void {
  if (values.dryRun && values.yes) throw new UsageError("Pass either --dry-run or --yes, not both");
}

export function hasTerminal(): boolean {
  return process.stdin.isTTY === true && process.stdout.isTTY === true;
}

export async function consented(
  { args, json }: { readonly args: ConsentArgs; readonly json: boolean },
  question: string,
  refusal = "This step requires confirmation",
): Promise<boolean> {
  if (args.yes) return true;
  if (json || !hasTerminal()) throw new UsageError(refusal, CONSENT_HINT);
  return confirm({ initialValue: false, message: question });
}
