import { version } from "../../../package.json";
import { availableText, updateNotice } from "../update/notice";
import type { SetupFinding, SetupInput, SetupProbe } from "./types";

export const UPDATE_PROBE: SetupProbe = { id: "update", run: updateFindings, scope: "update" };

function updateFindings(input: SetupInput): SetupFinding[] {
  const notice = updateNotice(version, input.env);
  if (notice === null) return [];
  return [{ command: notice.command, id: UPDATE_PROBE.id, problem: availableText(notice), scope: "update" }];
}
