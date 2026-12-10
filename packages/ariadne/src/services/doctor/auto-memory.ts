import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { type JsonObject, readJsonObject } from "../hooks/settings-file";
import { AUTO_MEMORY_KEY } from "../hooks/settings-keys";
import { runGit } from "../repo";
import { type DoctorCheck, pass, warn } from "./result";

export type AutoMemoryScope = "local" | "project" | "user";
export type AutoMemorySettings = { scope: AutoMemoryScope; label: string; settings: JsonObject | null };
export type AutoMemoryDecision =
  | { off: boolean; by: "variable"; value: string }
  | { off: boolean; by: "settings"; scope: AutoMemoryScope; label: string; value: unknown }
  | { off: false; by: "nothing" };

export const AUTO_MEMORY_VARIABLE = "CLAUDE_CODE_DISABLE_AUTO_MEMORY";
export const LOCAL_SETTINGS = ".claude/settings.local.json";
export const PROJECT_SETTINGS = ".claude/settings.json";
export const AUTO_MEMORY_INSTALL_COMMAND = "ari install --agent claude --hooks";

const NAME = "Claude Code auto memory";
const CONFIG_DIRECTORY_VARIABLE = "CLAUDE_CONFIG_DIR";
const TRUE_VALUES: ReadonlySet<string> = new Set(["1", "true", "yes", "on"]);
const FALSE_VALUES: ReadonlySet<string> = new Set(["0", "false", "no", "off"]);
const USER_SETTINGS = "settings.json";
const USER_DIRECTORY = ".claude";
const GIT_DIRECTORY = ".git";
const UNSEEN = "managed settings and --settings are not checked";

export function decideAutoMemory(
  variable: string | undefined,
  settings: readonly AutoMemorySettings[],
): AutoMemoryDecision {
  const value = (variable ?? "").trim();
  const lower = value.toLowerCase();
  if (TRUE_VALUES.has(lower)) return { by: "variable", off: true, value };
  if (FALSE_VALUES.has(lower)) return { by: "variable", off: false, value };
  for (const { label, scope, settings: found } of settings) {
    if (found === null || !Object.hasOwn(found, AUTO_MEMORY_KEY)) continue;
    return { by: "settings", label, off: found[AUTO_MEMORY_KEY] === false, scope, value: found[AUTO_MEMORY_KEY] };
  }
  return { by: "nothing", off: false };
}

export function installDecides(decision: AutoMemoryDecision): boolean {
  if (decision.off) return false;
  return decision.by === "nothing" || (decision.by === "settings" && decision.scope === "user");
}

export function userSettings(environment: NodeJS.ProcessEnv): { base: string; file: string; label: string } {
  const configured = environment[CONFIG_DIRECTORY_VARIABLE];
  const base = configured ? configured : join(homedir(), USER_DIRECTORY);
  const label = configured ? join(configured, USER_SETTINGS) : `~/${USER_DIRECTORY}/${USER_SETTINGS}`;
  return { base, file: USER_SETTINGS, label };
}

export async function checkAutoMemory(root: string, environment: NodeJS.ProcessEnv): Promise<DoctorCheck> {
  return autoMemoryCheck(autoMemoryDecisionAt(root, await mainCheckout(root), environment));
}

export function autoMemoryDecisionAt(
  root: string,
  checkout: string,
  environment: NodeJS.ProcessEnv,
): AutoMemoryDecision {
  const user = userSettings(environment);
  const settings: AutoMemorySettings[] = [
    { label: LOCAL_SETTINGS, scope: "local", settings: readJsonObject(checkout, LOCAL_SETTINGS) },
    { label: PROJECT_SETTINGS, scope: "project", settings: readJsonObject(root, PROJECT_SETTINGS) },
    { label: user.label, scope: "user", settings: readJsonObject(user.base, user.file) },
  ];
  return decideAutoMemory(environment[AUTO_MEMORY_VARIABLE], settings);
}

function autoMemoryCheck(decision: AutoMemoryDecision): DoctorCheck {
  switch (decision.by) {
    case "variable":
      if (decision.off) return pass(NAME, `${AUTO_MEMORY_VARIABLE}=${decision.value} turns it off`);
      return warn(
        NAME,
        `${AUTO_MEMORY_VARIABLE}=${decision.value} turns it on, whatever the settings files say`,
        `Unset ${AUTO_MEMORY_VARIABLE} in the environment that starts Claude Code`,
      );
    case "settings":
      if (decision.off) return pass(NAME, `${decision.label} sets ${AUTO_MEMORY_KEY} to false (${UNSEEN})`);
      return warn(
        NAME,
        `${decision.label} sets ${AUTO_MEMORY_KEY} to ${JSON.stringify(decision.value)}, which turns it on (${UNSEEN})`,
        decision.scope === "user"
          ? `Run '${AUTO_MEMORY_INSTALL_COMMAND}', whose project setting outranks ${decision.label}, or remove ${AUTO_MEMORY_KEY} from it`
          : `Remove ${AUTO_MEMORY_KEY} from ${decision.label}`,
      );
    case "nothing":
      return warn(
        NAME,
        `nothing turns it off, so Claude Code keeps a memory beside ari's (${UNSEEN})`,
        AUTO_MEMORY_INSTALL_COMMAND,
      );
  }
}

async function mainCheckout(root: string): Promise<string> {
  const result = await runGit(root, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  const common = result.stdout.trim();
  return basename(common) === GIT_DIRECTORY ? dirname(common) : root;
}
