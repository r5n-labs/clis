import { existsSync } from "node:fs";
import { join } from "node:path";
import { Exit } from "@r5n/cli-core";
import { parseConfig } from "../domain/config";
import { resolvePack } from "../domain/packs";
import type { InstalledGitHooks } from "./hooks/git";
import type { InstalledHooks } from "./hooks/install";
import { installHooks, requireHookAgent } from "./hooks/registry";
import {
  type InstallAction,
  jsonObjectText,
  parseJsonObject,
  settingsText,
  writeSettings,
} from "./hooks/settings-file";
import { ARI_DIRECTORY, defaultConfigText, listProjectPacks, readConfig } from "./store";

export type InitOptions = { pack?: string; agents?: readonly string[]; gitHooks?: boolean };
export type InitResult = {
  root: string;
  config: InstallAction;
  pack: string;
  agentsMd: { path: string; action: InstallAction };
  hooks: (InstalledHooks | InstalledGitHooks)[];
};

type BlockMarker = { marker: string; start: number };

export const AGENTS_FILE = "AGENTS.md";
export const BLOCK_BEGIN = "<!-- ari:begin -->";
const BLOCK_END = "<!-- ari:end -->";
const MARKER_LINE = /^ {0,3}(<!-- ari:(?:begin|end) -->)\s*$/;
const FENCE = /^ {0,3}(`{3,}(?=[^`]*$)|~{3,})/;
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})[ \t]*\r?$/;
const CONFIG_FILE = `${ARI_DIRECTORY}/config.json`;
const GIT_AGENT = "git";
const CRLF = "\r\n";
const LF = "\n";
const BLOCK_LINES = [
  BLOCK_BEGIN,
  "## Ariadne",
  "",
  "This repository tracks work as Ariadne (`ari`) tasks. Work in this loop:",
  "",
  "1. Run `ari next` and follow the one action it prints.",
  "2. Change only files inside the active task's `scope`.",
  "3. Run `ari check` to evaluate the current stage's gates.",
  "4. Run `ari done`; it records evidence and advances. Fix what it reports and run it again.",
  "",
  "ari is this project's memory: record what you learn with `ari note \"<text>\"` (`--global` for the whole project) and reload a task's context with `ari context`. Never record tokens, private host names or personal data: `.ari/tasks/` and `.ari/knowledge/` are committed.",
  "Before you ask a person to approve a design, run `ari snapshot`.",
  'If you are stuck, ask a person with `ari block <id> --reason "<question>"` and stop. Only people run `ari approve`, `ari amend`, `ari resolve` and `ari trust`.',
  "Edit task contracts (`.ari/tasks/*.md`) and designs (`.ari/designs/*.md`), never other files under `.ari/`. `ari --help --json` describes every command.",
  BLOCK_END,
];

export function upsertAgentsBlock(root: string): { path: string; action: InstallAction } {
  const next = agentsBlockText(settingsText(root, AGENTS_FILE));
  return { action: writeSettings(root, AGENTS_FILE, next), path: AGENTS_FILE };
}

export function initialiseConfig(root: string, pack: string | null): InstallAction {
  return writeSettings(root, CONFIG_FILE, configText(settingsText(root, CONFIG_FILE), pack));
}

export function configText(text: string | null, pack: string | null): string {
  const base = text ?? defaultConfigText();
  if (pack === null) return base;
  const settings = parseJsonObject(CONFIG_FILE, base);
  if (parseConfig(settings).pack === pack) return base;
  return jsonObjectText(base, { ...settings, pack });
}

export async function initialiseProject(root: string, options: InitOptions = {}): Promise<InitResult> {
  const requested = [...(options.agents ?? []), ...(options.gitHooks === true ? [GIT_AGENT] : [])];
  const agents = [...new Set(requested)];
  for (const agent of agents) requireHookAgent(agent);
  const projectPacks = existsSync(join(root, ARI_DIRECTORY)) ? listProjectPacks(root) : [];
  const pack = options.pack === undefined ? null : resolvePack(options.pack, projectPacks).name;
  const configAction = initialiseConfig(root, pack);
  const agentsMd = upsertAgentsBlock(root);
  const hooks: (InstalledHooks | InstalledGitHooks)[] = [];
  for (const agent of agents) hooks.push(await installHooks(root, agent));
  return { agentsMd, config: configAction, hooks, pack: readConfig(root).pack, root };
}

export function agentsBlockText(existing: string | null): string {
  const text = existing ?? "";
  const newline = text.includes(CRLF) ? CRLF : LF;
  const block = BLOCK_LINES.join(newline);
  const markers = blockMarkers(text);
  const [begin, end] = markers;
  if (begin === undefined) {
    const separator = text.length === 0 ? "" : text.endsWith(newline) ? newline : `${newline}${newline}`;
    return `${text}${separator}${block}${newline}`;
  }
  if (markers.length !== 2 || begin.marker !== BLOCK_BEGIN || end?.marker !== BLOCK_END) {
    throw new Exit(
      `${AGENTS_FILE} has a damaged ari block: expect one ${BLOCK_BEGIN} followed by one ${BLOCK_END}`,
      `Remove the ari markers and the lines between them from ${AGENTS_FILE}, then run 'ari init' again`,
    );
  }
  return `${text.slice(0, begin.start)}${block}${text.slice(end.start + BLOCK_END.length)}`;
}

function blockMarkers(text: string): BlockMarker[] {
  const markers: BlockMarker[] = [];
  let fence: { mark: string; markers: number } | null = null;
  let offset = 0;
  for (const line of text.split(LF)) {
    const mark = FENCE.exec(line)?.[1];
    if (fence === null && mark !== undefined) fence = { mark, markers: markers.length };
    else if (fence !== null && closesFence(line, fence.mark)) {
      markers.length = fence.markers;
      fence = null;
    }
    const marker = MARKER_LINE.exec(line)?.[1];
    if (marker !== undefined) markers.push({ marker, start: offset + line.indexOf(marker) });
    offset += line.length + LF.length;
  }
  return markers;
}

function closesFence(line: string, mark: string): boolean {
  return FENCE_CLOSE.exec(line)?.[1]?.startsWith(mark) === true;
}
