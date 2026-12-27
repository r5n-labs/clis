import { PERMISSION_UNDO, readAgentPermission } from "../presence/agents";
import { STORED_METHOD_NAMES } from "../presence/types";
import { type DoctorCheck, fail, pass, visibleLine } from "./result";

export const AGENT_APPROVALS = "agent approvals";

const OFF = "off: only a person starts 'ari approve'";

export function checkAgentApprovals(): DoctorCheck {
  const read = readAgentPermission();
  switch (read.status) {
    case "absent":
      return pass(AGENT_APPROVALS, OFF);
    case "invalid":
      return fail(AGENT_APPROVALS, visibleLine(read.reason), PERMISSION_UNDO);
    case "valid": {
      const { method, setAt } = read.value;
      const detail = `on since ${setAt}: agents may start 'ari approve', and only ${STORED_METHOD_NAMES[method]} confirms a decision; '${PERMISSION_UNDO}' turns it off`;
      return pass(AGENT_APPROVALS, visibleLine(detail));
    }
  }
}
