import { Exit, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { DETACHED_GIT_ENVIRONMENT, type GitEnvironment } from "../git-environment";
import { CONFIG_UNSET, type GitRunner, runGit, SUCCESS, splitNul } from "../repo";

export type GitSetting = readonly [key: string, value: string];

export const REPOSITORY = ".git";

const NO_HOOKS_SETTING: GitSetting = ["core.hooksPath", "/dev/null"];
const FILTER_KEYS = "^filter\\.";
const FILTER_KEY = /^filter\.(.+)\.(?:clean|smudge|process|required)$/;
const UNSETTABLE_NAME = /[=\n]/;
const FILTER_OFF_SETTINGS: readonly GitSetting[] = [
  ["clean", ""],
  ["smudge", ""],
  ["process", ""],
  ["required", "false"],
];

export async function copySettings(root: string): Promise<GitSetting[]> {
  const listed = await runGit(root, ["config", "--null", "--name-only", "--get-regexp", FILTER_KEYS], {
    allowedExitCodes: [SUCCESS, CONFIG_UNSET],
  });
  const drivers = [...new Set(splitNul(listed.stdout).flatMap((key) => FILTER_KEY.exec(key)?.[1] ?? []))];
  const unsettable = drivers.find((driver) => UNSETTABLE_NAME.test(driver));
  if (unsettable !== undefined) {
    throw new Exit(
      `Cannot prepare the review copy: git cannot switch off the filter "${unsettable}", because its name has an = or a line break`,
      "Rename the filter in your git configuration, then run the review again",
      FAILURE_EXIT_CODE,
      { tag: "ReviewCopyFilterName" },
    );
  }
  const filters = drivers.flatMap((driver) =>
    FILTER_OFF_SETTINGS.map(([name, value]): GitSetting => [`filter.${driver}.${name}`, value]),
  );
  return [NO_HOOKS_SETTING, ...filters];
}

export function settingArguments(settings: readonly GitSetting[]): string[] {
  return settings.flatMap(([key, value]) => ["-c", `${key}=${value}`]);
}

export function copyGit(settings: readonly GitSetting[]): GitRunner {
  const configured = settingArguments(settings);
  return (directory, args, options = {}) =>
    runGit(directory, [...configured, ...args], { ...options, env: { ...copyEnvironment(directory), ...options.env } });
}

function copyEnvironment(directory: string): GitEnvironment {
  return { ...DETACHED_GIT_ENVIRONMENT, GIT_WORK_TREE: directory };
}
