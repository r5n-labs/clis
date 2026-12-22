import { existsSync } from "node:fs";
import { userManifestPath } from "../install/user-manifest";
import { runSetupProbes, USER_SETUP } from "../setup-check/check";
import { type DoctorCheck, pass, warn } from "./result";

const NAME = "user setup";
const IN_PLACE = "everything ~/.ari/user-install.json lists is in place";
const UNREADABLE_HINT = "Fix or remove the file, then run 'ari doctor' again";

export function checkUserSetup(environment: NodeJS.ProcessEnv): DoctorCheck[] {
  const listed = existsSync(userManifestPath(environment));
  const { findings, unreadable } = runSetupProbes({ agent: null, env: environment, workspace: null }, USER_SETUP);
  if (findings.length === 0 && unreadable.length === 0) return listed ? [pass(NAME, IN_PLACE)] : [];
  const problems = [
    ...findings.map(({ problem }) => problem),
    ...unreadable.map(({ file, reason }) => `${file} ${reason}`),
  ];
  const commands = [...new Set(findings.map(({ command }) => `'${command}'`))];
  const hint = commands.length === 0 ? UNREADABLE_HINT : `Run ${commands.join(" and ")}`;
  return [warn(NAME, problems.join("; "), hint)];
}
