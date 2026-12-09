import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { Suggestion } from "@r5n/cli-core";
import { detectLegacy, type LegacyFindings, legacyReason, legacyUninstallCommand } from "./legacy/detect";

const GIT_ENTRY = ".git";
const LOCATION_VARIABLES = ["GIT_DIR", "GIT_WORK_TREE"] as const;

export function legacySuggestions(cwd: string, environment: NodeJS.ProcessEnv = process.env): Suggestion[] {
  const root = LOCATION_VARIABLES.some((name) => environment[name]) ? null : repositoryRoot(cwd);
  const found: LegacyFindings[] = [
    ...(root === null ? [] : [detectLegacy(root, "project")]),
    detectLegacy(homedir(), "user"),
  ];
  return found.flatMap((findings) => {
    const command = legacyUninstallCommand(findings);
    return command === null ? [] : [{ command, reason: legacyReason(findings) }];
  });
}

function repositoryRoot(directory: string): string | null {
  if (existsSync(join(directory, GIT_ENTRY))) return directory;
  const parent = dirname(directory);
  return parent === directory ? null : repositoryRoot(parent);
}
