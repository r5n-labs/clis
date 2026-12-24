import { APPLY_COMMAND, cachedRelease } from "../update/notice";
import { type DoctorCheck, pass, warn } from "./result";

const NAME = "ari update";
const DATE_CHARACTERS = 10;

export function checkUpdate(current: string, environment: NodeJS.ProcessEnv): DoctorCheck[] {
  const release = cachedRelease(current, environment);
  if (release === null) return [];
  const checked = release.checkedAt.slice(0, DATE_CHARACTERS);
  return release.newer
    ? [warn(NAME, `Ariadne ${release.latest} is available (this is ${current}; checked ${checked})`, APPLY_COMMAND)]
    : [pass(NAME, `Ariadne ${current} is up to date (the newest release is ${release.latest}; checked ${checked})`)];
}
