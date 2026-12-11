import { notifyLogPath, type RunPaths, runLogDirectory } from "../run-queue/paths";
import { appendLog, type ProcessRecorder } from "./output";
import { privateDirectory } from "./turns";

export function notifyRecorder(paths: RunPaths, run: string, heading: string): ProcessRecorder {
  return {
    launch: () => {
      privateDirectory(paths.logs);
      privateDirectory(runLogDirectory(paths, run));
      const log = appendLog(notifyLogPath(paths, run));
      log.note(heading);
      return { exit: () => undefined, log, parser: null };
    },
  };
}
