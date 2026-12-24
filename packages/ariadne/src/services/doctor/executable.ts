import { detectBinary } from "../agents/detect";
import { checkAriOnPath } from "../install/self-check";
import { globalInstallCommand } from "../update/installer";
import { type DoctorCheck, fail, pass, warn } from "./result";

const NAME = "ari on PATH";
const VERSION_PATTERN = /\d+(?:\.\d+)+[\w.+-]*/;

export async function checkExecutable(running: string): Promise<DoctorCheck> {
  const install = globalInstallCommand();
  const onPath = checkAriOnPath(Bun.which("ari"));
  if (!onPath.ok) return fail(NAME, onPath.detail, install);
  const found = await detectBinary(["ari"]);
  const path = found.path ?? onPath.detail;
  if (found.version === null) {
    return warn(NAME, `${path} did not report a version`, `${path} --version`);
  }
  const reported = VERSION_PATTERN.exec(found.version)?.[0] ?? found.version;
  if (reported === running) return pass(NAME, `${path} (Ariadne ${reported})`);
  return warn(NAME, `${path} is Ariadne ${reported}, but this is Ariadne ${running}`, `${install}@${running}`);
}
