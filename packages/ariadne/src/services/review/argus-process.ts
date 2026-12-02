import { Exit } from "@r5n/cli-core";
import { type ArgusStep, argusStepVariables, type ReviewArgus } from "../../domain/review-argus";
import type { AriConfig } from "../../domain/types";
import { type AgentProcessResult, minimalEnvironment, runTrustedProcess } from "../agent-process";

export type ArgusContext = { root: string; config: AriConfig; argus: ReviewArgus };

export const ARGUS_START_FAILED = "ArgusStartFailed";
export const MAX_OUTPUT_BYTES = 16 * 1024 * 1024;

const FAILURE_EXIT_CODE = 1;

export async function startArgus(
  context: ArgusContext,
  step: ArgusStep,
  argv: string[],
  seconds: number,
): Promise<AgentProcessResult | string> {
  try {
    return await runTrustedProcess(argv, {
      action: step === "import" ? "start argus to import review verdicts" : "start argus to collect review evidence",
      cwd: context.root,
      environment: minimalEnvironment(argusStepVariables(step)),
      maxCaptureBytes: MAX_OUTPUT_BYTES,
      reapGroup: true,
      startFailure: (program, cause) =>
        new Exit(`argus could not start: ${program}`, "Install argus or fix review.argus.command", FAILURE_EXIT_CODE, {
          cause,
          tag: ARGUS_START_FAILED,
        }),
      stdout: "capture",
      timeoutSeconds: seconds,
      trust: { config: context.config, root: context.root },
    });
  } catch (error) {
    if (error instanceof Exit && error._tag === ARGUS_START_FAILED) return error.message;
    throw error;
  }
}
