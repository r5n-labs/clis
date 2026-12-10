import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { withoutComments } from "../hooks/json-edit";
import { isJsonObject } from "../hooks/settings-file";
import { displayPath, type InstallScope } from "../integrations/scope";
import { holdsAriServer, LEGACY_MCP_TARGETS } from "./mcp";
import { isAriSkill, LEGACY_SKILL_TARGETS, legacySkillNames, legacySkillPath } from "./skills";
import { hasTomlBlock } from "./toml-block";

export type LegacyFindings = { scope: InstallScope; mcp: string[]; skills: string[] };

const MAX_FILE_BYTES = 1024 * 1024;
const UNINSTALL_COMMAND = "ari uninstall";
const USER_SCOPE_FLAG = "--scope user";
const YES_FLAG = "--yes";

export function detectLegacy(base: string, scope: InstallScope): LegacyFindings {
  const mcp = LEGACY_MCP_TARGETS.flatMap((target) => {
    const file = target[scope];
    if (file === null) return [];
    const text = readSmallFile(join(base, file));
    if (text === null) return [];
    const found = target.format === "toml" ? hasTomlBlock(text) : jsonHoldsServer(text);
    return found ? [displayPath(scope, file)] : [];
  });
  const skills = LEGACY_SKILL_TARGETS.flatMap((target) =>
    legacySkillNames(target.agent).flatMap((name) => {
      const file = legacySkillPath(target, name);
      return isAriSkill(readSmallFile(join(base, file))) ? [displayPath(scope, file)] : [];
    }),
  );
  return { mcp, skills, scope };
}

export function hasLegacy(findings: LegacyFindings): boolean {
  return findings.mcp.length + findings.skills.length > 0;
}

export function legacyUninstallCommand(findings: LegacyFindings): string | null {
  if (!hasLegacy(findings)) return null;
  const flags = [
    ...(findings.mcp.length > 0 ? ["--mcp"] : []),
    ...(findings.skills.length > 0 ? ["--skills"] : []),
    ...(findings.scope === "user" ? [USER_SCOPE_FLAG] : []),
    YES_FLAG,
  ];
  return [UNINSTALL_COMMAND, ...flags].join(" ");
}

export function legacyReason(findings: LegacyFindings): string {
  const left = [
    ...(findings.mcp.length > 0 ? ["an MCP entry that starts the removed 'ari mcp serve'"] : []),
    ...(findings.skills.length > 0 ? ["skills that name removed commands"] : []),
  ];
  const where = findings.scope === "user" ? " in your home directory" : "";
  return `ari 0.7 left ${left.join(", and ")}${where}`;
}

function jsonHoldsServer(text: string): boolean {
  try {
    const value: unknown = JSON.parse(withoutComments(text));
    return isJsonObject(value) && holdsAriServer(value);
  } catch {
    return false;
  }
}

function readSmallFile(path: string): string | null {
  try {
    const stats = statSync(path);
    if (!stats.isFile() || stats.size > MAX_FILE_BYTES) return null;
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}
