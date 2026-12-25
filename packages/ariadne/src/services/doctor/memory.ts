import { Exit } from "@r5n/cli-core";
import { keptBytes, protectedBytes } from "../knowledge";
import { readSleepFacts } from "../sleep";
import { type SleepDue, sleepDue } from "../sleep-due";
import { listKnowledge } from "../store";
import { type DoctorCheck, fail, pass, warn } from "./result";

const KNOWLEDGE = "knowledge size";
const SLEEP = "sleep";
const SLEEP_COMMAND = "ari memory --sleep";
const DOCTOR_COMMAND = "ari doctor";
const PERSON_HINT = "A person archives a constraint or decision, or raises knowledge.maxBytes in .ari/config.json";
const RENAME_HINT =
  "A person renames an entry named agents, claude or gemini (git mv .ari/knowledge/<id>.md .ari/knowledge/<new-id>.md), archives a constraint or decision, or raises knowledge.maxBytes in .ari/config.json";

export async function checkMemory(root: string): Promise<DoctorCheck[]> {
  try {
    const due = sleepDue(await readSleepFacts(root));
    return [sizeCheck(root, due), dueCheck(due)];
  } catch (error) {
    if (!(error instanceof Exit)) throw error;
    const how = error.hint === undefined || error.hint.length === 0 ? "Fix it by hand" : error.hint.replace(/\.$/, "");
    return [fail("knowledge", error.message, `${how}, then run '${DOCTOR_COMMAND}' again`)];
  }
}

function sizeCheck(root: string, { activeBytes, maxBytes }: SleepDue): DoctorCheck {
  const used = `${activeBytes} of ${maxBytes} bytes of active knowledge`;
  if (activeBytes <= maxBytes) return pass(KNOWLEDGE, used);
  const entries = listKnowledge(root);
  const held = protectedBytes(entries);
  if (held > maxBytes) {
    return warn(
      KNOWLEDGE,
      `${used}: over the budget, and constraints and decisions alone hold ${held} bytes, so the sleep pass archives nothing for it`,
      PERSON_HINT,
    );
  }
  const kept = keptBytes(entries);
  if (kept <= maxBytes) return warn(KNOWLEDGE, `${used}: over the budget`, SLEEP_COMMAND);
  return warn(
    KNOWLEDGE,
    `${used}: over the budget, and constraints, decisions and entries named agents, claude or gemini hold ${kept} bytes, so the sleep pass archives nothing for it`,
    RENAME_HINT,
  );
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
    case "stale":
      return `${due.stale} entr${due.stale === 1 ? "y waits" : "ies wait"} to be archived as exact duplicates or by decay`;
    case "candidates": {
      const { clusters, decisions, notes } = due.candidates;
      return `${clusters} cluster(s), ${notes} note(s) and ${decisions} decision(s) are waiting for a proposal`;
    }
  }
}
