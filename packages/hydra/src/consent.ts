import { args, canPrompt, confirm, UsageError } from "@r5n/cli-core";

export type ConsentArgs = { dryRun: boolean; yes: boolean };

export const consentArgs = args({
  dryRun: { alias: "n", default: false, description: "List what would change, change nothing", type: "boolean" },
  yes: { alias: "y", default: false, description: "Go ahead without a confirmation prompt", type: "boolean" },
});

const CONSENT_HINT = "Pass --yes to go ahead, or --dry-run to only list what it would do";

export function checkConsentArgs(values: ConsentArgs): void {
  if (values.dryRun && values.yes) throw new UsageError("Pass either --dry-run or --yes, not both");
}

export async function consented(
  { args, json }: { readonly args: Pick<ConsentArgs, "yes">; readonly json: boolean },
  question: string,
  refusal = "This step requires confirmation",
  hint = CONSENT_HINT,
): Promise<boolean> {
  if (args.yes) return true;
  if (!canPrompt({ json })) throw new UsageError(refusal, hint);
  return confirm({ initialValue: false, message: question });
}
