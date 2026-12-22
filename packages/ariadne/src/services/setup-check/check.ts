import { errorMessage } from "@r5n/cli-core";
import {
  AGENTS_BLOCK_PROBE,
  GIT_HOOKS_PROBE,
  PROJECT_HOOKS_PROBE,
  TRUST_PROBE,
  USER_HOOKS_PROBE,
  USER_SKILL_PROBE,
} from "./probes";
import { SetupUnreadable, setupReader } from "./reader";
import type { SetupInput, SetupProbe, SetupResult, SetupScope } from "./types";

export const SETUP_PROBES: readonly SetupProbe[] = [
  USER_HOOKS_PROBE,
  USER_SKILL_PROBE,
  TRUST_PROBE,
  PROJECT_HOOKS_PROBE,
  AGENTS_BLOCK_PROBE,
  GIT_HOOKS_PROBE,
];

export const USER_SETUP: readonly SetupScope[] = ["user"];
export const ALL_SETUP: readonly SetupScope[] = ["user", "project"];

export function runSetupProbes(
  input: SetupInput,
  scopes: readonly SetupScope[],
  probes: readonly SetupProbe[] = SETUP_PROBES,
): SetupResult {
  const read = setupReader();
  const findings = probes
    .filter((probe) => scopes.includes(probe.scope))
    .flatMap((probe) => {
      try {
        return probe.run(input, read);
      } catch (error) {
        if (!(error instanceof SetupUnreadable)) {
          read.unreadable.push({ file: `the ${probe.id} check`, reason: `failed: ${errorMessage(error)}` });
        }
        return [];
      }
    });
  return { findings, unreadable: read.unreadable };
}
