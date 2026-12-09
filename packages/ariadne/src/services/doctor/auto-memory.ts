import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { readJsonObject } from "../hooks/settings-file";
import { AUTO_MEMORY_KEY } from "../hooks/settings-keys";
import { runGit } from "../repo";
import { type DoctorCheck, pass, warn } from "./result";

type SettingsFile = { label: string; base: string; file: string };

const NAME = "Claude Code auto memory";
const VARIABLE = "CLAUDE_CODE_DISABLE_AUTO_MEMORY";
const CONFIG_DIRECTORY_VARIABLE = "CLAUDE_CONFIG_DIR";
const TRUE_VALUES: ReadonlySet<string> = new Set(["1", "true", "yes", "on"]);
const FALSE_VALUES: ReadonlySet<string> = new Set(["0", "false", "no", "off"]);
const LOCAL_SETTINGS = ".claude/settings.local.json";
const PROJECT_SETTINGS = ".claude/settings.json";
const USER_SETTINGS = "settings.json";
const USER_DIRECTORY = ".claude";
const GIT_DIRECTORY = ".git";
const INSTALL_COMMAND = "ari install --agent claude";
const UNSEEN = "managed settings and --settings are not checked";

export async function checkAutoMemory(root: string, environment: NodeJS.ProcessEnv): Promise<DoctorCheck> {
  const variable = (environment[VARIABLE] ?? "").trim();
  const value = variable.toLowerCase();
  if (TRUE_VALUES.has(value)) return pass(NAME, `${VARIABLE}=${variable} turns it off`);
  if (FALSE_VALUES.has(value)) {
    return warn(
      NAME,
      `${VARIABLE}=${variable} turns it on, whatever the settings files say`,
      `Unset ${VARIABLE} in the environment that starts Claude Code`,
    );
  }
  for (const settings of await settingsFiles(root, environment)) {
    const found = readJsonObject(settings.base, settings.file);
    if (found === null || !Object.hasOwn(found, AUTO_MEMORY_KEY)) continue;
    const set = JSON.stringify(found[AUTO_MEMORY_KEY]);
    if (found[AUTO_MEMORY_KEY] === false) {
      return pass(NAME, `${settings.label} sets ${AUTO_MEMORY_KEY} to false (${UNSEEN})`);
    }
    return warn(
      NAME,
      `${settings.label} sets ${AUTO_MEMORY_KEY} to ${set}, which turns it on (${UNSEEN})`,
      `Remove ${AUTO_MEMORY_KEY} from ${settings.label}`,
    );
  }
  return warn(NAME, `nothing turns it off, so Claude Code keeps a memory beside ari's (${UNSEEN})`, INSTALL_COMMAND);
}

async function settingsFiles(root: string, environment: NodeJS.ProcessEnv): Promise<SettingsFile[]> {
  const configured = environment[CONFIG_DIRECTORY_VARIABLE];
  const user = configured ? configured : join(homedir(), USER_DIRECTORY);
  const userLabel = configured ? join(configured, USER_SETTINGS) : `~/${USER_DIRECTORY}/${USER_SETTINGS}`;
  return [
    { base: await mainCheckout(root), file: LOCAL_SETTINGS, label: LOCAL_SETTINGS },
    { base: root, file: PROJECT_SETTINGS, label: PROJECT_SETTINGS },
    { base: user, file: USER_SETTINGS, label: userLabel },
  ];
}

async function mainCheckout(root: string): Promise<string> {
  const result = await runGit(root, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  const common = result.stdout.trim();
  return basename(common) === GIT_DIRECTORY ? dirname(common) : root;
}
