import { Cancel, canPrompt, confirm, Exit, FAILURE_EXIT_CODE, note } from "@r5n/cli-core";
import type { AriConfig } from "../../domain/types";
import { grantTrust, needsTrust, TRUST_ENVIRONMENT_VARIABLE, trustedByEnvironment, trustStatus } from "./status";
import type { TrustedCommand } from "./subject";

export type TrustContext = { root: string; config: AriConfig };

const PROMPT_TITLE = "Commands that ari would run for this repository";
const HIDDEN_CHARACTERS = /(?![\t\n])[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;
const FURTHER_LINE = "\n    ";
const HEX_RADIX = 16;
const ESCAPE_DIGITS = 4;

export async function requireTrustedConfig({ config, root }: TrustContext, action: string): Promise<void> {
  if (trustedByEnvironment()) return;
  const status = trustStatus(root, config);
  if (!needsTrust(status)) return;
  if (canPrompt() && (await askToTrust(status.root, status.commands))) {
    grantTrust(root, config, status);
    return;
  }
  const reason =
    status.state === "changed"
      ? "the commands in .ari changed since you trusted them"
      : "nobody has trusted the commands in .ari on this machine";
  throw new Exit(
    `Cannot ${action}: ${reason}`,
    `A person reviews them with 'ari approve --config' and trusts them with 'ari approve --config --yes', or set ${TRUST_ENVIRONMENT_VARIABLE}=1 where the repository is already trusted, such as in CI`,
    FAILURE_EXIT_CODE,
    { tag: "ConfigNotTrusted" },
  );
}

export function commandLines(commands: readonly TrustedCommand[]): string[] {
  return commands
    .flatMap(({ command, environment, model, source }) => [
      `${source}: ${command}`,
      ...(model === undefined ? [] : [`  model: ${model}`]),
      ...(environment === null ? [] : [`  environment: ${environment}`]),
    ])
    .map(visibleText);
}

function visibleText(text: string): string {
  return text.replace(HIDDEN_CHARACTERS, escapeCharacter).replaceAll("\n", FURTHER_LINE);
}

function escapeCharacter(character: string): string {
  return character
    .split("")
    .map((unit) => `\\u${unit.charCodeAt(0).toString(HEX_RADIX).padStart(ESCAPE_DIGITS, "0")}`)
    .join("");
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
