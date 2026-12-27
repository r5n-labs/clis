import { isDeepStrictEqual } from "node:util";
import { Exit, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { configProblem, parseConfig } from "../domain/config";
import {
  type InstallAction,
  isJsonObject,
  jsonObjectText,
  parseJsonObject,
  settingsText,
  writeSettings,
} from "./hooks/settings-file";
import { ARI_DIRECTORY, defaultConfigText } from "./store";

type BlockMarker = { marker: string; start: number };

export const AGENTS_FILE = "AGENTS.md";
export const BLOCK_BEGIN = "<!-- ari:begin -->";
const BLOCK_END = "<!-- ari:end -->";
const MARKER_LINE = /^ {0,3}(<!-- ari:(?:begin|end) -->)\s*$/;
const FENCE = /^ {0,3}(`{3,}(?=[^`]*$)|~{3,})/;
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})[ \t]*\r?$/;
const CONFIG_FILE = `${ARI_DIRECTORY}/config.json`;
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
  "ari is this project's memory: record what you learn with `ari note \"<text>\"` (`--global` for the whole project) and reload a task's context with `ari context`. Never record tokens or credentials, and record private host names and personal data only with `ari note --local`, which stays in this clone: `.ari/tasks/` and `.ari/knowledge/` are committed.",
  "Before you ask a person to approve a design, run `ari memory --snapshot`.",
  'If you are stuck, run `ari task <id> --block "<question>"`, file the answer that you suggest, or the reason for a changed contract, with `ari propose`, tell the person the one command that it prints, and stop. Only people decide: never run `ari memory --restore`, and start `ari approve` only when the session start says that you may.',
  "Under `.ari/`, edit only the active task's design (`.ari/designs/<id>.md`), and its contract (`.ari/tasks/<id>.md`) only when the stage asks for it. `ari --help --json` describes every command.",
  BLOCK_END,
];

export function upsertAgentsBlock(root: string): { path: string; action: InstallAction } {
  const next = agentsBlockText(settingsText(root, AGENTS_FILE));
  return { action: writeSettings(root, AGENTS_FILE, next), path: AGENTS_FILE };
}

export function initialiseConfig(
  root: string,
  pack: string | null,
  runSetup: readonly string[] | null = null,
): InstallAction {
  return writeSettings(root, CONFIG_FILE, configText(settingsText(root, CONFIG_FILE), pack, runSetup));
}

export function configText(
  text: string | null,
  pack: string | null,
  runSetup: readonly string[] | null = null,
): string {
  const base = text ?? defaultConfigText();
  const settings = parseJsonObject(CONFIG_FILE, base);
  const current = parseConfig(settings);
  const packChanged = pack !== null && current.pack !== pack;
  const setup = runSetup === null || isDeepStrictEqual(current.run.setup, [runSetup]) ? null : [runSetup];
  if (!packChanged && setup === null) return base;
  const withPack = packChanged ? { ...settings, pack } : settings;
  const run = isJsonObject(settings.run) ? settings.run : {};
  const next = setup === null ? withPack : { ...withPack, run: { ...run, setup } };
  const problem = configProblem(next);
  if (problem === null) return jsonObjectText(base, next);
  throw new Exit(
    `ari cannot write the configuration: ${problem}`,
    `Fix ${CONFIG_FILE}, then run 'ari install' again`,
    FAILURE_EXIT_CODE,
    { tag: "InvalidConfig" },
  );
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
      `The AGENTS.md block in ${AGENTS_FILE} is damaged: expect one ${BLOCK_BEGIN} followed by one ${BLOCK_END}`,
      `Remove the ari markers and the lines between them from ${AGENTS_FILE}, then run 'ari install' again`,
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
