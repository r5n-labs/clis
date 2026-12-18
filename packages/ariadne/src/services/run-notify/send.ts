import { Exit, errorMessage, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import type { AriConfig, RunNotify } from "../../domain/types";
import { minimalEnvironment, runTrustedProcess } from "../agent-process";
import { notifyRecorder } from "../run-ledger/notify-log";
import { reasonOf } from "../run-queue/git";
import { notifyLogPath, type RunPaths } from "../run-queue/paths";
import type { TrustContext } from "../trust/guard";
import { needsTrust, trustedByEnvironment, trustStatus } from "../trust/status";
import type { NotifyEvent } from "./events";

export type NotifyFailureCause = "trust" | "start" | "exit" | "timeout" | "error" | "lock" | "queue";
export type NotifyFailure = { cause: NotifyFailureCause; warning: string };
export type SendContext = { config: AriConfig; notify: RunNotify; root: string; paths: RunPaths; run: string };

const ACTION = "run the notify command";
const CONFIG_NOT_TRUSTED = "ConfigNotTrusted";
const NOTIFY_START_FAILED = "NotifyStartFailed";
const TRUST_HINT =
  "A person reviews them with 'ari approve --config' and trusts them with 'ari approve --config --yes'";
const NO_CAPTURE = 0;
const SUCCESS = 0;

export async function sendEvent(
  context: SendContext,
  event: NotifyEvent,
  heading: string,
): Promise<NotifyFailure | null> {
  const { config, notify, paths, root, run } = context;
  const log = notifyLogPath(paths, run);
  try {
    const result = await runTrustedProcess([...notify.command], {
      action: ACTION,
      cwd: paths.mainCheckout,
      environment: minimalEnvironment(notify.env),
      maxCaptureBytes: NO_CAPTURE,
      reapGroup: true,
      recorder: notifyRecorder(paths, run, heading),
      startFailure: (program, cause) =>
        new Exit(
          `run.notify could not start: ${program}`,
          "Fix run.notify.command in .ari/config.json",
          FAILURE_EXIT_CODE,
          { cause, tag: NOTIFY_START_FAILED },
        ),
      stdin: `${JSON.stringify(event)}\n`,
      stdout: "log",
      timeoutSeconds: notify.timeoutSeconds,
      trust: { config, root },
      trustCheck: requireTrustWithoutPrompt,
    });
    if (result.timedOut) {
      return {
        cause: "timeout",
        warning: `run.notify did not end within ${notify.timeoutSeconds} s and was stopped; its output is in ${log}`,
      };
    }
    if (result.exitCode !== SUCCESS) {
      return { cause: "exit", warning: `run.notify exited ${result.exitCode}; its output is in ${log}` };
    }
    return null;
  } catch (error) {
    return failureOf(error);
  }
}

async function requireTrustWithoutPrompt({ config, root }: TrustContext, action: string): Promise<void> {
  if (trustedByEnvironment() || !needsTrust(trustStatus(root, config))) return;
  throw new Exit(
    `Cannot ${action}: the commands in .ari are not trusted on this machine`,
    TRUST_HINT,
    FAILURE_EXIT_CODE,
    { tag: CONFIG_NOT_TRUSTED },
  );
}

function failureOf(error: unknown): NotifyFailure {
  if (!(error instanceof Exit)) return { cause: "error", warning: `run.notify failed: ${errorMessage(error)}` };
  if (error._tag === CONFIG_NOT_TRUSTED)
    return { cause: "trust", warning: `run.notify did not run: ${reasonOf(error)}` };
  if (error._tag === NOTIFY_START_FAILED) return { cause: "start", warning: reasonOf(error) };
  return { cause: "error", warning: `run.notify failed: ${reasonOf(error)}` };
}
