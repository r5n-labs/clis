import type { LegacyState } from "../install/types";
import { claudeStateFixes } from "../legacy/claude-state";
import { type LegacyFindings, legacyUninstallCommand } from "../legacy/detect";
import { type DoctorCheck, warn } from "./result";

const MCP_NAME = "legacy MCP servers";
const SKILLS_NAME = "legacy skills";
const USER_SUFFIX = " (user)";
const CLAUDE_NAME = "legacy MCP servers (Claude Code)";

export function legacyChecks(state: LegacyState): DoctorCheck[] {
  return [...scopeChecks(state.project), ...scopeChecks(state.user), ...claudeChecks(state)];
}

function scopeChecks(findings: LegacyFindings): DoctorCheck[] {
  const command = legacyUninstallCommand(findings);
  if (command === null) return [];
  const suffix = findings.scope === "user" ? USER_SUFFIX : "";
  const mcp =
    findings.mcp.length === 0
      ? []
      : [
          warn(
            `${MCP_NAME}${suffix}`,
            `${findings.mcp.join(", ")} start the removed 'ari mcp serve', so agents report a failing server`,
            command,
          ),
        ];
  const skills =
    findings.skills.length === 0
      ? []
      : [
          warn(
            `${SKILLS_NAME}${suffix}`,
            `${findings.skills.length} skill file(s) from ari 0.7 name removed commands: ${findings.skills.join(", ")}`,
            command,
          ),
        ];
  return [...mcp, ...skills];
}

function claudeChecks({ claude }: LegacyState): DoctorCheck[] {
  if (claude.length === 0) return [];
  const files = [...new Set(claude.map((server) => server.file))].join(", ");
  const where = claude.map((server) => (server.project === null ? "user scope" : server.project)).join(", ");
  return [
    warn(
      CLAUDE_NAME,
      `${files} registers an 'ari mcp serve' server (${where}), which no longer starts; ari never edits that file`,
      claudeStateFixes(claude).join("; "),
    ),
  ];
}
