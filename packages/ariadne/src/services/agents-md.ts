import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Exit, updateJson } from "@r5n/cli-core";
import { resolvePack } from "../domain/packs";
import type { InstalledGitHooks } from "./hooks/git";
import type { InstalledHooks } from "./hooks/install";
import { installHooks, requireHookAgent } from "./hooks/registry";
import { existingMode, type InstallAction, readJsonObject, writeAtomically } from "./hooks/settings-file";
import { ARI_DIRECTORY, initialiseStore, listProjectPacks, readConfig } from "./store";

export type InitOptions = { pack?: string; agents?: readonly string[]; gitHooks?: boolean };
export type InitResult = {
  root: string;
  config: InstallAction;
  pack: string;
  agentsMd: { path: string; action: InstallAction };
  hooks: (InstalledHooks | InstalledGitHooks)[];
};

const AGENTS_FILE = "AGENTS.md";
const BLOCK_BEGIN = "<!-- ari:begin -->";
const BLOCK_END = "<!-- ari:end -->";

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
  'Record learnings with `ari note "<text>"` and reload context with `ari context`. If you are stuck, ask a human with `ari block <id> --reason "<question>"`.',
  "Edit task contracts (`.ari/tasks/*.md`) and designs, never other files under `.ari/`: ari writes them. `ari --help --json` describes every command.",
  BLOCK_END,
];

function agentsBlock(newline = LF): string {
  return BLOCK_LINES.join(newline);
}

export function upsertAgentsBlock(root: string): { path: string; action: InstallAction } {
  const path = join(root, AGENTS_FILE);
  if (!existsSync(path)) {
    writeAtomically(path, `${agentsBlock()}${LF}`, undefined);
    return { action: "created", path: AGENTS_FILE };
  }
  const text = readFileSync(path, "utf8");
  const next = withBlock(text);
  if (next === text) return { action: "unchanged", path: AGENTS_FILE };
  writeAtomically(path, next, existingMode(path));
  return { action: "updated", path: AGENTS_FILE };
}

export async function initialiseProject(root: string, options: InitOptions = {}): Promise<InitResult> {
  const requested = [...(options.agents ?? []), ...(options.gitHooks === true ? [GIT_AGENT] : [])];
  const agents = [...new Set(requested)];
  for (const agent of agents) requireHookAgent(agent);
  const projectPacks = existsSync(join(root, ARI_DIRECTORY)) ? listProjectPacks(root) : [];
  const pack = options.pack === undefined ? null : resolvePack(options.pack, projectPacks).name;
  const created = initialiseStore(root);
  const config = created ? "created" : "unchanged";
  const configAction = pack === null ? config : withPack(root, pack, config);
  const agentsMd = upsertAgentsBlock(root);
  const hooks: (InstalledHooks | InstalledGitHooks)[] = [];
  for (const agent of agents) hooks.push(await installHooks(root, agent));
  return { agentsMd, config: configAction, hooks, pack: readConfig(root).pack, root };
}

function withBlock(text: string): string {
  const newline = text.includes(CRLF) ? CRLF : LF;
  const block = agentsBlock(newline);
  const begin = text.indexOf(BLOCK_BEGIN);
  const end = text.indexOf(BLOCK_END);
  const markers = occurrences(text, BLOCK_BEGIN) + occurrences(text, BLOCK_END);
  if (markers === 0) {
    const separator = text.length === 0 ? "" : text.endsWith(newline) ? newline : `${newline}${newline}`;
    return `${text}${separator}${block}${newline}`;
  }
  if (markers !== 2 || begin === -1 || end < begin) {
    throw new Exit(
      `${AGENTS_FILE} has a damaged ari block: expect one ${BLOCK_BEGIN} followed by one ${BLOCK_END}`,
      `Remove the ari markers and the lines between them from ${AGENTS_FILE}, then run 'ari init' again`,
    );
  }
  return `${text.slice(0, begin)}${block}${text.slice(end + BLOCK_END.length)}`;
}

function occurrences(text: string, marker: string): number {
  return text.split(marker).length - 1;
}

function withPack(root: string, pack: string, action: InstallAction): InstallAction {
  if (readConfig(root).pack === pack) return action;
  const path = join(root, CONFIG_FILE);
  const value = readJsonObject(root, CONFIG_FILE) ?? {};
  writeAtomically(path, updateJson(readFileSync(path, "utf8"), { ...value, pack }), existingMode(path));
  return action === "created" ? "created" : "updated";
}
