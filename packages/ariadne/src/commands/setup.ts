import { existsSync } from "node:fs";
import { join } from "node:path";
import { canPrompt, Exit, FAILURE_EXIT_CODE, UsageError } from "@r5n/cli-core";
import { defineCommand } from "../define-command";
import { checkExecutable } from "../services/doctor/executable";
import { describeChanges, observe } from "../services/setup/changes";
import { requireVisibleSkills, resolveClaude, runSession, sessionEnvironment } from "../services/setup/claude";
import { noticeText } from "../services/setup/notice";
import { setupArgv } from "../services/setup/settings";
import { requireSetupSkill } from "../services/setup/skill";
import { setupWarnings } from "../services/setup/warnings";
import { CONFIG_PATH, readConfig } from "../services/store";
import { renderSetupReport } from "./setup-render";
import { projectRoot } from "./shared";

const INIT_COMMAND = "ari init --agents claude --skills claude";

export const setup = defineCommand({
  description:
    "After 'ari install': start Claude Code on /ariadne-setup to tune ari to this repository's tests and checks (a person starts it)",
  examples: ["ari setup"],
  json: false,
  name: "setup",
  run: async (ctx) => {
    if (!canPrompt(ctx)) {
      throw new UsageError(
        "ari setup needs a terminal: it starts an interactive Claude Code session",
        "Run it yourself in a terminal; only a person starts it, never a script or an agent",
      );
    }
    const root = await projectRoot();
    requireInitialised(root);
    requireVisibleSkills();
    const { dropped, environment } = sessionEnvironment();
    const warnings = await requireAri(ctx.cli.version ?? "", environment);
    const claude = resolveClaude(root, environment);
    await requireSetupSkill(root);
    const notices = [...setupWarnings(root, dropped), ...warnings].map((warning) => `warning: ${warning}\n`);
    process.stderr.write(`${notices.join("")}${noticeText()}`);
    const before = await observe(root);
    const exitCode = await runSession(setupArgv(claude), { cwd: root, environment });
    const changes = await describeChanges(root, before);
    ctx.output.result({ ...changes, exitCode }, renderSetupReport);
    return exitCode;
  },
});

function requireInitialised(root: string): void {
  if (!existsSync(join(root, CONFIG_PATH))) {
    throw new Exit("Ariadne is not initialised in this repository", `Run '${INIT_COMMAND}'`, FAILURE_EXIT_CODE, {
      tag: "NotInitialised",
    });
  }
  readConfig(root);
}

async function requireAri(version: string, environment: Record<string, string>): Promise<string[]> {
  const check = await checkExecutable(version, environment);
  if (check.status === "fail") {
    throw new Exit(
      "ari is not in an absolute entry of PATH, so the session could not start it",
      "Put the directory of ari in PATH as an absolute path: ari ignores relative entries, which a repository can fill",
      FAILURE_EXIT_CODE,
      { tag: "AriNotFound" },
    );
  }
  return check.status === "warn" ? [`${check.detail}; the session will run that ari`] : [];
}
