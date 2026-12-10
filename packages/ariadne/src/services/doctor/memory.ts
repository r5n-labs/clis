import { Exit } from "@r5n/cli-core";
import { readSleepFacts } from "../sleep";
import { type SleepDue, sleepDue } from "../sleep-due";
import { type DoctorCheck, fail, pass, warn } from "./result";

const KNOWLEDGE = "knowledge size";
const SLEEP = "sleep";
const SLEEP_COMMAND = "ari memory --sleep";
const DOCTOR_COMMAND = "ari doctor";

export async function checkMemory(root: string): Promise<DoctorCheck[]> {
  try {
    const due = sleepDue(await readSleepFacts(root));
    return [sizeCheck(due), dueCheck(due)];
  } catch (error) {
    if (!(error instanceof Exit)) throw error;
    const how = error.hint === undefined || error.hint.length === 0 ? "Fix it by hand" : error.hint.replace(/\.$/, "");
    return [fail("knowledge", error.message, `${how}, then run '${DOCTOR_COMMAND}' again`)];
  }
}

function sizeCheck({ activeBytes, maxBytes }: SleepDue): DoctorCheck {
  const used = `${activeBytes} of ${maxBytes} bytes of active knowledge`;
  if (activeBytes <= maxBytes) return pass(KNOWLEDGE, used);
  return warn(KNOWLEDGE, `${used}: over the budget`, SLEEP_COMMAND);
}

function dueCheck(due: SleepDue): DoctorCheck {
  if (!due.due) return pass(SLEEP, "nothing to consolidate");
  const reasons = due.reasons.map((reason) => describe(reason, due));
  return warn(SLEEP, `sleep is due: ${reasons.join("; ")}`, SLEEP_COMMAND);
}

function describe(reason: SleepDue["reasons"][number], due: SleepDue): string {
  switch (reason) {
    case "journals":
      return `journals of done tasks remain (${due.journaled.join(", ")})`;
    case "budget":
      return `active knowledge exceeds ${due.maxBytes} bytes`;
    case "candidates": {
      const { clusters, decisions, notes } = due.candidates;
      return `${clusters} cluster(s), ${notes} note(s) and ${decisions} decision(s) are waiting for a proposal`;
    }
  }
}
