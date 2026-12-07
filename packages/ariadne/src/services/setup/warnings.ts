import { existsSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { importedPaths } from "../../domain/instruction-imports";
import { HOOK_ADAPTERS } from "../hooks/adapters";
import { agentHooksInstalled } from "../hooks/install";
import { escapedText } from "./escape";
import { readInside } from "./inside";

const AGENTS_FILE = "AGENTS.md";
const CLAUDE_INSTRUCTION_FILES = ["CLAUDE.md", ".claude/CLAUDE.md", "CLAUDE.local.md"];
const MAX_IMPORT_DEPTH = 5;
const HOOKS_AGENT = "claude";
const HOOKS_COMMAND = `ari hooks install --agent ${HOOKS_AGENT}`;

export function setupWarnings(root: string, dropped: readonly string[]): string[] {
  return [
    ...hooksWarnings(root),
    ...hiddenInstructions(root),
    ...(dropped.length === 0
      ? []
      : [
          `${dropped.length} relative PATH ${dropped.length === 1 ? "entry was" : "entries were"} left out of the session's PATH: ${dropped.join(", ")}`,
        ]),
  ];
}

function hooksWarnings(root: string): string[] {
  const adapter = HOOK_ADAPTERS.find((candidate) => candidate.name === HOOKS_AGENT);
  if (adapter === undefined) return [];
  try {
    return agentHooksInstalled(root, adapter)
      ? []
      : [
          `ari's hooks are not installed for Claude Code, so they will not guard .ari/ or 'ari trust' in the session; run '${HOOKS_COMMAND}' first`,
        ];
  } catch {
    return [`${adapter.file} cannot be read as JSON, so ari cannot tell whether its hooks are installed`];
  }
}

function hiddenInstructions(root: string): string[] {
  const agents = join(root, AGENTS_FILE);
  if (!existsSync(agents)) return [];
  return CLAUDE_INSTRUCTION_FILES.filter((file) => {
    const path = join(root, file);
    return existsSync(path) && !reaches(root, path, agents, new Set(), MAX_IMPORT_DEPTH);
  }).map(
    (file) =>
      `${escapedText(file)} does not import ${AGENTS_FILE}, so Claude Code skips ${AGENTS_FILE} and ari's block in it; add the line @${AGENTS_FILE} (or @../${AGENTS_FILE} from .claude/)`,
  );
}

function reaches(root: string, file: string, target: string, seen: Set<string>, depth: number): boolean {
  const real = realPath(file);
  if (real === realPath(target)) return true;
  if (depth === 0 || seen.has(real)) return false;
  seen.add(real);
  const reading = readInside(root, file);
  if (reading.state !== "text") return false;
  return importedPaths(reading.text).some((imported) => {
    const path = resolve(dirname(file), imported);
    return existsSync(path) && reaches(root, path, target, seen, depth - 1);
  });
}

function realPath(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}
