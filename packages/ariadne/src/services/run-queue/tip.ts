import { basename } from "node:path";
import { Exit } from "@r5n/cli-core";
import { parseConfig } from "../../domain/config";
import { parseContract } from "../../domain/contract";
import type { InvalidTask } from "../../domain/next";
import { parsePack } from "../../domain/packs";
import type { AriConfig, Pack, Task } from "../../domain/types";
import { absolutePathEnvironment } from "../absolute-path";
import { DETACHED_GIT_ENVIRONMENT } from "../git-environment";
import { parseRecord } from "../record-schema";
import { ARI_DIRECTORY, CONFIG_PATH, CONTRACT_EXTENSION, isTaskId, RECORD_EXTENSION, TASKS_DIRECTORY } from "../store";
import { git } from "./git";

export type TipState = { config: AriConfig; projectPacks: Pack[]; tasks: Task[]; invalid: InvalidTask[] };

const NUL = "\0";
const LINE_BREAK = 0x0a;
const SPACE = " ";
const TAB = "\t";
const BLOB = "blob";
const PACKS_PREFIX = `${ARI_DIRECTORY}/packs/`;
const TASKS_PREFIX = `${ARI_DIRECTORY}/${TASKS_DIRECTORY}/`;
const PACK_EXTENSION = ".yaml";
const GIT_ARGV = ["git", "--no-optional-locks", "--no-replace-objects", "cat-file", "--batch"];

export async function readTip(root: string, commit: string): Promise<TipState> {
  const files = await filesAt(root, commit, ARI_DIRECTORY);
  const configText = files.get(CONFIG_PATH);
  const config = parseConfig(configText === undefined ? {} : parsedJson(configText, CONFIG_PATH));
  const projectPacks = [...files]
    .filter(([path]) => path.startsWith(PACKS_PREFIX) && path.endsWith(PACK_EXTENSION))
    .map(([path, text]) => parsePack(text, path));
  const tasks: Task[] = [];
  const invalid: InvalidTask[] = [];
  for (const id of idsWith(files, CONTRACT_EXTENSION)) {
    try {
      const contract = parseContract(id, files.get(`${TASKS_PREFIX}${id}${CONTRACT_EXTENSION}`) ?? "", config);
      const recordText = files.get(`${TASKS_PREFIX}${id}${RECORD_EXTENSION}`);
      if (recordText === undefined) throw new Exit(`Task "${id}" has no record at ${commit}`, "Commit its record");
      tasks.push({ contract, record: parseRecord(id, parsedJson(recordText, `${TASKS_PREFIX}${id}.json`)) });
    } catch (error) {
      if (!(error instanceof Exit)) throw error;
      invalid.push({ hint: error.hint ?? "", id, problem: error.message });
    }
  }
  return { config, invalid, projectPacks, tasks };
}

export async function statusesAt(root: string, commit: string): Promise<Map<string, unknown>> {
  const files = await filesAt(root, commit, `${ARI_DIRECTORY}/${TASKS_DIRECTORY}`);
  const statuses = new Map<string, unknown>();
  for (const id of idsWith(files, RECORD_EXTENSION)) {
    try {
      const record = JSON.parse(files.get(`${TASKS_PREFIX}${id}${RECORD_EXTENSION}`) ?? "") as { status?: unknown };
      statuses.set(id, record.status);
    } catch {
      statuses.set(id, null);
    }
  }
  return statuses;
}

export async function filesAt(root: string, commit: string, prefix: string): Promise<Map<string, string>> {
  const listed = await git(root, ["ls-tree", "-r", "-z", "--full-tree", commit, "--", prefix]);
  const entries = listed.stdout
    .split(NUL)
    .filter((line) => line.length > 0)
    .flatMap((line) => {
      const [head = "", path = ""] = line.split(TAB);
      const [, type, object] = head.split(SPACE);
      return type === BLOB && object !== undefined ? [{ object, path }] : [];
    });
  if (entries.length === 0) return new Map();
  const blobs = await catFiles(
    root,
    entries.map((entry) => entry.object),
  );
  return new Map(entries.map((entry, index) => [entry.path, blobs[index] ?? ""]));
}

async function catFiles(root: string, objects: readonly string[]): Promise<string[]> {
  const child = Bun.spawn(GIT_ARGV, {
    cwd: root,
    env: { ...process.env, ...absolutePathEnvironment(), ...DETACHED_GIT_ENVIRONMENT },
    stderr: "pipe",
    stdin: new TextEncoder().encode(`${objects.join("\n")}\n`),
    stdout: "pipe",
  });
  const [bytes, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).bytes(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (exitCode !== 0) throw new Error(`git cat-file --batch failed in ${root}: ${stderr.trim()}`);
  const decoder = new TextDecoder();
  const texts: string[] = [];
  let offset = 0;
  for (const _object of objects) {
    const end = bytes.indexOf(LINE_BREAK, offset);
    const header = decoder.decode(bytes.subarray(offset, end)).split(SPACE);
    const size = Number(header[2] ?? "0");
    texts.push(decoder.decode(bytes.subarray(end + 1, end + 1 + size)));
    offset = end + 1 + size + 1;
  }
  return texts;
}

function idsWith(files: ReadonlyMap<string, string>, extension: string): string[] {
  return [...files.keys()]
    .filter((path) => path.startsWith(TASKS_PREFIX) && path.endsWith(extension))
    .map((path) => basename(path, extension))
    .filter(isTaskId);
}

function parsedJson(text: string, label: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Exit(`${label} is not valid JSON (${reason})`, `Fix ${label} on the branch`);
  }
}
