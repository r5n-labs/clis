import { type PathEnvironment, whichAbsolute } from "../absolute-path";
import { detectBinary } from "../agents/detect";
import { checkAriOnPath } from "../install/self-check";
import { type DoctorCheck, fail, pass, warn } from "./result";

const NAME = "ari on PATH";
const VERSION_PATTERN = /\d+(?:\.\d+)+[\w.+-]*/;
const INSTALL_COMMAND = "bun add -g @r5n/ariadne";

export async function checkExecutable(running: string, environment?: PathEnvironment): Promise<DoctorCheck> {
  const onPath = checkAriOnPath(environment === undefined ? Bun.which("ari") : whichAbsolute("ari", environment));
  if (!onPath.ok) return fail(NAME, onPath.detail, INSTALL_COMMAND);
  const found = await detectBinary(["ari"], environment);
  const path = found.path ?? onPath.detail;
  if (found.version === null) {
    return warn(NAME, `${path} did not report a version`, `${path} --version`);
  }
  const reported = VERSION_PATTERN.exec(found.version)?.[0] ?? found.version;
  if (reported === running) return pass(NAME, `${path} (Ariadne ${reported})`);
  return warn(NAME, `${path} is Ariadne ${reported}, but this is Ariadne ${running}`, `${INSTALL_COMMAND}@${running}`);
}
