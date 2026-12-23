import { args, type CommandContext, Exit, FAILURE_EXIT_CODE, log, UsageError } from "@r5n/cli-core";
import { type AriadneState, defineCommand } from "../define-command";
import { insideRun, RUN_VARIABLE } from "../services/run-marker";
import {
  continueUserInstall,
  managerRun,
  requireMethod,
  runManager,
  targetVersion,
  userInstallPresent,
} from "../services/update/apply";
import { type CheckResult, checkNow } from "../services/update/check";
import { NOTIFY_KEY, type NotifySetting, notifySetting } from "../services/update/enabled";
import { type InstallMethod, installMethod, runningEntry, updateArgv } from "../services/update/installer";
import { releaseRefreshLock } from "../services/update/refresh";
import { isNewer } from "../services/update/version";
import { type NotifyDocument, renderNotify, renderUpdate, type UpdateDocument } from "./update-render";

type UpdateContext = CommandContext<AriadneState, typeof updateArgs>;
type Mode = "check" | "dry-run" | "apply";

const APPLY_COMMAND = "ari update --apply";
const NOTIFY_VALUES: readonly NotifySetting[] = ["on", "off"];

const updateArgs = args({
  apply: {
    description: "Update ari through the package manager that installed it; a person runs it in a terminal",
    type: "boolean",
  },
  dryRun: { alias: "d", description: "Show the command that --apply would run, and run nothing", type: "boolean" },
  notify: { description: "Turn the update notices and the daily check on or off: on or off", type: "string" },
});

export const update = defineCommand({
  args: updateArgs,
  description: "Check for a newer ari, or update it with --apply",
  examples: [
    "ari update",
    "ari update --json",
    "ari update --dry-run",
    "ari update --apply",
    "ari update --notify off",
  ],
  json: true,
  name: "update",
  tier: "advanced",
  run: async (ctx) => runUpdate(ctx),
});

async function runUpdate(ctx: UpdateContext): Promise<void> {
  const { notify } = ctx.args;
  const apply = ctx.args.apply === true;
  const dryRun = ctx.args.dryRun === true;
  if (notify !== undefined) {
    ctx.output.result(storeNotify(ctx, notify, apply || dryRun), renderNotify);
    return;
  }
  const mode: Mode = dryRun ? "dry-run" : apply ? "apply" : "check";
  if (mode === "apply") requireAttended(ctx.json);
  const entry = runningEntry();
  const method = installMethod(entry);
  if (mode !== "check") requireMethod(method, entry);
  const current = ctx.cli.version ?? "";
  const checked = await foregroundCheck(current);
  const document = updateDocument(current, checked, method);
  const upToDate = checked.latest !== null && !document.updateAvailable;
  if (mode === "check" || method === null || upToDate) {
    ctx.output.result(document, renderUpdate);
    return;
  }
  const present = userInstallPresent();
  if (mode === "dry-run") {
    ctx.output.result({ ...document, userInstall: present ? "planned" : "absent" }, renderUpdate);
    return;
  }
  await runManager(managerRun(method, targetVersion(current, checked.latest)));
  if (present) await continueUserInstall(checked.latest);
  ctx.output.result({ ...document, applied: true, userInstall: present ? "ran" : "absent" }, renderUpdate);
}

async function foregroundCheck(current: string): Promise<CheckResult> {
  try {
    const checked = await checkNow(current, process.env);
    if (checked.warning !== null) log.warn(checked.warning);
    return checked;
  } finally {
    releaseRefreshLock();
  }
}

function updateDocument(current: string, checked: CheckResult, method: InstallMethod | null): UpdateDocument {
  return {
    applied: false,
    checkedAt: checked.checkedAt,
    command: method === null ? null : updateArgv(method, targetVersion(current, checked.latest)).join(" "),
    current,
    latest: checked.latest,
    method,
    notify: notifySetting(process.env),
    reason: checked.reason,
    updateAvailable: isNewer(checked.latest, current),
    userInstall: null,
  };
}

function storeNotify(ctx: UpdateContext, value: string, combined: boolean): NotifyDocument {
  if (combined) throw new UsageError("--notify cannot be combined with --apply or --dry-run", "Run them one at a time");
  const setting = NOTIFY_VALUES.find((candidate) => candidate === value);
  if (setting === undefined) {
    throw new UsageError(
      `--notify takes on or off, not "${value}"`,
      "Run 'ari update --notify off' or 'ari update --notify on'",
    );
  }
  ctx.config.set(NOTIFY_KEY, setting);
  return { notify: setting };
}

function requireAttended(json: boolean): void {
  if (insideRun()) {
    throw new Exit(
      `'${APPLY_COMMAND}' refuses to run inside an unattended 'ari run' (${RUN_VARIABLE} is set)`,
      `A person runs '${APPLY_COMMAND}' outside the agent's session`,
      FAILURE_EXIT_CODE,
      { tag: "UpdateInsideRun" },
    );
  }
  if (process.stdin.isTTY === true && process.stdout.isTTY === true && !json) return;
  throw new Exit(
    `'${APPLY_COMMAND}' installs a new ari, so it runs only when a person starts it in a terminal: stdin and stdout must both be terminals, without --json`,
    `A person runs '${APPLY_COMMAND}' in a terminal; 'ari update --dry-run' shows the command without running it`,
    FAILURE_EXIT_CODE,
    { tag: "UpdateNeedsTerminal" },
  );
}
