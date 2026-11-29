import { args, confirm, Exit } from "@r5n/cli-core";
import { DEFAULT_DRAIN_GROUP } from "./drain-group";

export type ConsentArgs = { dryRun: boolean; yes: boolean };

export const consentArgs = args({
  dryRun: { alias: "n", default: false, description: "List what would change, change nothing", type: "boolean" },
  yes: { alias: "y", default: false, description: "Go ahead without a confirmation prompt", type: "boolean" },
});

export const groupArg = args({
  group: {
    default: DEFAULT_DRAIN_GROUP,
    description: "Runner group that drained runners move into; no repository may use it",
    type: "string",
  },
});

export function checkConsentArgs(values: ConsentArgs): void {
  if (values.dryRun && values.yes) throw new Exit("Pass either --dry-run or --yes, not both");
}

export async function consented(values: ConsentArgs, question: string): Promise<boolean> {
  if (values.yes) return true;
  if (!process.stdout.isTTY) {
    throw new Exit(
      "This step requires confirmation",
      "Pass --yes to go ahead, or --dry-run to only list what it would do",
    );
  }
  return confirm({ initialValue: false, message: question });
}
