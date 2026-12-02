import { Cancel, canPrompt, confirm, Exit, note } from "@r5n/cli-core";
import type { AriConfig } from "../../domain/types";
import { grantTrust, needsTrust, TRUST_ENVIRONMENT_VARIABLE, trustedByEnvironment, trustStatus } from "./status";
import type { TrustedCommand } from "./subject";

export type TrustContext = { root: string; config: AriConfig };

const FAILURE_EXIT_CODE = 1;
const PROMPT_TITLE = "Commands that ari would run for this repository";

export async function requireTrustedConfig({ config, root }: TrustContext, action: string): Promise<void> {
  if (trustedByEnvironment()) return;
  const status = trustStatus(root, config);
  if (!needsTrust(status)) return;
  if (canPrompt() && (await askToTrust(status.root, status.commands))) {
    grantTrust(root, config);
    return;
  }
  const reason =
    status.state === "changed"
      ? "the commands in .ari changed since you trusted them"
      : "nobody has trusted the commands in .ari on this machine";
  throw new Exit(
    `Cannot ${action}: ${reason}`,
    `Review them with 'ari trust', trust them with 'ari trust --yes', or set ${TRUST_ENVIRONMENT_VARIABLE}=1 where the repository is already trusted, such as in CI`,
    FAILURE_EXIT_CODE,
    { tag: "ConfigNotTrusted" },
  );
}

export function commandLines(commands: readonly TrustedCommand[]): string[] {
  return commands.flatMap(({ command, environment, source }) => [
    `${source}: ${command}`,
    ...(environment === null ? [] : [`  environment: ${environment}`]),
  ]);
}

export async function askToTrust(root: string, commands: readonly TrustedCommand[]): Promise<boolean> {
  note(commandLines(commands).join("\n"), PROMPT_TITLE);
  try {
    return await confirm({ initialValue: false, message: `Trust these commands in ${root}?` });
  } catch (error) {
    if (error instanceof Cancel) return false;
    throw error;
  }
}
