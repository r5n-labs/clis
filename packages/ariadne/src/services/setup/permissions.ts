import { join } from "node:path";
import { isJsonObject, parseJsonObject } from "../hooks/settings-file";
import { escapedText } from "./escape";
import { readInside } from "./inside";

export type PermissionRules = ReadonlyMap<string, ReadonlySet<string> | null>;

const SETTINGS_FILES = [".claude/settings.json", ".claude/settings.local.json"];
const RULE_LISTS = ["allow", "ask", "deny"];

export function readPermissionRules(root: string): PermissionRules {
  return new Map(SETTINGS_FILES.map((file) => [file, rulesOf(root, file)]));
}

export function permissionNotes(before: PermissionRules, after: PermissionRules): string[] {
  return SETTINGS_FILES.flatMap((file) => {
    const now = after.get(file) ?? null;
    const was = before.get(file) ?? null;
    if (now === null) {
      return was === null
        ? []
        : [`${file} cannot be read as JSON inside the repository now, so ari cannot list its permission rules`];
    }
    const added = [...now].filter((rule) => !(was ?? new Set<string>()).has(rule)).sort();
    return added.map((rule) => `${file} gained the permission rule ${escapedText(rule)}, which outlives this session`);
  });
}

function rulesOf(root: string, file: string): ReadonlySet<string> | null {
  const reading = readInside(root, join(root, file));
  if (reading.state === "absent") return new Set();
  if (reading.state === "unsafe") return null;
  try {
    const permissions = parseJsonObject(file, reading.text).permissions;
    if (!isJsonObject(permissions)) return new Set();
    return new Set(
      RULE_LISTS.flatMap((list) => {
        const rules = permissions[list];
        return Array.isArray(rules)
          ? rules.filter((rule): rule is string => typeof rule === "string").map((rule) => `${list} ${rule}`)
          : [];
      }),
    );
  } catch {
    return null;
  }
}
