import fs from "node:fs";
import { basename, dirname, join, normalize, resolve } from "node:path";
import { input, inputFile, inputLines, loadSource, plain, type Query } from "./reference-kit";

type Operation = [name: string, ...args: never[]];
type Act = (...args: never[]) => unknown;
type Environment = Record<string, string>;

const STATE = ".git/ari";
const OTHERS_BITS = 0o077;
export const TEMPORARY_NAME = /\/\.[\w-]+(\.[\w-]+)?\.tmp/g;
const ACCOUNT_HOME_FIELD = 8;
const REASON = /is not valid (JSON|YAML) \((?!E[A-Z]+: ).*?\)(?=\\?"|\\n|, so )/g;
const UNREAD = /cannot be read \(JSON Parse error: .*?\)(?=\\?"|\\n|, so )/g;

const messageOf = (error: unknown): string => {
  if (!(error instanceof Error)) throw error;
  const hint = "hint" in error ? ` | ${JSON.stringify(error.hint ?? "")}` : "";
  return `refused ${JSON.stringify(error.message)}${hint}`;
};

export const withoutReasons = (text: string): string =>
  text.replaceAll(REASON, "is not valid $1 (<reason>)").replaceAll(UNREAD, "cannot be read (<reason>)");

export async function answered(run: () => unknown): Promise<string> {
  const { stableStringify } = await loadSource("domain/json.ts");
  try {
    const value = await run();
    return value === undefined ? "ok nothing" : `ok ${JSON.stringify(JSON.parse(stableStringify(value)))}`;
  } catch (error) {
    return messageOf(error);
  }
}

export function filesUnder(root: string, path: string): string[] {
  return fs
    .readdirSync(join(root, path))
    .sort()
    .flatMap((name) => {
      const file = `${path}/${name}`;
      const stats = fs.lstatSync(join(root, file));
      const access = (stats.mode & OTHERS_BITS) === 0 ? "private" : "open";
      if (stats.isSymbolicLink()) return [`${file} link ${fs.readlinkSync(join(root, file))}`];
      if (stats.isDirectory()) return [`${file} ${access} directory`, ...filesUnder(root, file)];
      return [`${file} ${access} ${JSON.stringify(fs.readFileSync(join(root, file), "utf8"))}`];
    });
}

async function acts(root: string): Promise<Record<string, Act>> {
  const store = await loadSource("services/store.ts");
  const paths = await loadSource("services/ari-paths.ts");
  const { parseEntry } = await loadSource("domain/knowledge.ts");
  const { addNote, newRecord } = await loadSource("domain/record.ts");
  const { resolvePack } = await loadSource("domain/packs.ts");
  const state = join(root, STATE);
  const place = (path: string): string => join(root, path);
  return {
    ...paths,
    appendJournal: (event) => store.appendJournal(state, event),
    clearActive: (id) => store.clearActive(state, id),
    contractFile: store.contractFile,
    createTaskFiles: (id, at, text) => store.createTaskFiles(root, state, newRecord(id, at), text),
    defaultConfigText: store.defaultConfigText,
    designArtifacts: (name, id) =>
      paths.designArtifacts(name === null ? null : resolvePack(name, store.listProjectPacks(root)), id),
    failUpdate: (id, message) =>
      store.updateRecord(root, state, id, () => {
        throw new Error(message);
      }),
    isAriPath: store.isAriPath,
    knowledgeIds: () => store.knowledgeIds(root),
    link: (target, path) => fs.symlinkSync(target, place(path)),
    listKnowledge: () => store.listKnowledge(root),
    listProjectPacks: () => store.listProjectPacks(root),
    listTasks: () => store.listTasks(root, store.readConfig(root)),
    makeDirectory: (path, mode) => {
      fs.mkdirSync(place(path), { recursive: true });
      fs.chmodSync(place(path), mode);
    },
    note: (id, text, at) => store.updateRecord(root, state, id, (record: unknown) => addNote(record, text, at)),
    outsideAri: store.outsideAri,
    packFile: store.packFile,
    projectPackNames: () => store.projectPackNames(root),
    put: (path, text) => {
      fs.mkdirSync(dirname(place(path)), { recursive: true });
      fs.writeFileSync(place(path), text);
    },
    readActive: () => store.readActive(state),
    readConfig: () => store.readConfig(root),
    readProjectPack: (name) => store.readProjectPack(root, name),
    readRecord: (id) => store.readRecord(root, id),
    readTask: (id) => store.readTask(root, id, store.readConfig(root)),
    recordFile: store.recordFile,
    recordIds: () => store.recordIds(root),
    remove: (path) => fs.rmSync(place(path), { force: true, recursive: true }),
    removeJournal: (id) => store.removeJournal(state, id),
    takenTaskIds: () => store.takenTaskIds(root),
    taskIds: () => store.taskIds(root),
    writeActive: (task, since) => store.writeActive(state, { since, task }),
    writeEntry: (id, name, text) => store.writeKnowledgeEntry(root, { ...parseEntry(name, text), id }),
    writeRecord: (id, at) => store.writeRecord(root, newRecord(id, at)),
  };
}

async function pathLine([base, more]: [string, string]): Promise<string> {
  const absolute = `/${base}`;
  const named = [dirname(base), basename(base), basename(base, "b.md"), basename(base, ".md")];
  return JSON.stringify([normalize(base), join(base, more), resolve(absolute, more), ...named]);
}

function accountHome(): string {
  const entry = Bun.spawnSync(["/usr/bin/id", "-P"]).stdout.toString().trim();
  return entry.split(":")[ACCOUNT_HOME_FIELD] ?? "";
}

async function homesNow(): Promise<string> {
  const homes = await loadSource("services/integrations/user-paths.ts");
  const { homeDirectory } = await loadSource("services/presence/account-home.ts");
  const { agentVariable } = await loadSource("services/agent-marker.ts");
  const { insideRun } = await loadSource("services/run-marker.ts");
  const { claudeHome, codexHome, copilotHome, cursorHome, geminiHome, userHome, userReceipts, userState } = homes;
  const read = [userHome, claudeHome, codexHome, geminiHome, cursorHome, copilotHome, userState, userReceipts];
  const found = [homeDirectory(), ...read.map((home) => home())];
  return JSON.stringify([...found, agentVariable(), insideRun()]).replaceAll(accountHome(), "<account>");
}

function homesFor(env: Environment): string {
  const [script = "", checkout = ""] = process.argv.slice(1);
  const words = [process.execPath, "--no-env-file", "--config=/dev/null", script, checkout, "homes-now"];
  const ran = Bun.spawnSync(words, { env, stderr: "inherit" });
  if (ran.exitCode !== 0) throw new Error("The query for homes failed");
  return ran.stdout.toString();
}

export const storeQueries: Record<string, Query> = {
  failures: async () => {
    const { appendPrivately, restrictDirectory } = await loadSource("services/private-files.ts");
    const { entryAt, targetAt } = await loadSource("services/paths.ts");
    const { writeAtomically, writeExclusively } = await loadSource("services/store.ts");
    const calls: Record<string, (path: string) => unknown> = {
      append: (path) => appendPrivately(path, "x"),
      entry: (path) => entryAt(path) !== null,
      exclusive: (path) => writeExclusively(path, "x", () => new Error("exists")),
      list: (path) => {
        try {
          return fs.readdirSync(path).length;
        } catch (error) {
          if (error instanceof Error && "code" in error && error.code === "ENOENT") return 0;
          throw error;
        }
      },
      make: (path) => void fs.mkdirSync(path, { recursive: true }),
      read: (path) => fs.readFileSync(path, "utf8"),
      real: (path) => fs.realpathSync(path),
      remove: (path) => fs.rmSync(path, { force: true }),
      restrict: restrictDirectory,
      target: (path) => targetAt(path) !== null,
      temporary: (path) => void fs.mkdtempSync(path),
      write: (path) => writeAtomically(path, "x"),
    };
    const lines: string[] = [];
    for (const [name, place] of input(0) as [string, string][]) {
      const call = calls[name];
      if (!call) throw new Error(`No call ${name}`);
      lines.push(await answered(() => call(join(process.cwd(), place))));
    }
    return plain(lines.join("\n")).replaceAll(TEMPORARY_NAME, "/<temporary>");
  },
  homes: () => plain((input(0) as Environment[]).map(homesFor).join("\n")),
  "homes-now": homesNow,
  "node-paths": async () => {
    const asked = JSON.parse(inputFile(0)) as [string, string][];
    return (await Promise.all(asked.map(pathLine))).join("\n");
  },
  programs: async () => {
    const { absolutePathEnvironment, absoluteProgram } = await loadSource("services/absolute-path.ts");
    const [paths, programs] = input(0) as [string[], string[]];
    const lines = paths.flatMap((given) => {
      const PATH = given.replaceAll("<dir>", process.cwd());
      const found = programs.map((program) => absoluteProgram(program.replace("<dir>", process.cwd()), { PATH }));
      return [JSON.stringify([absolutePathEnvironment({ PATH }).PATH, ...found])];
    });
    return plain(lines.join("\n"));
  },
  store: async () => {
    const root = process.cwd();
    const known = await acts(root);
    const lines: string[] = [];
    for (const [name, ...args] of JSON.parse(inputFile(0)) as Operation[]) {
      const act = known[name];
      if (!act) throw new Error(`No operation ${name}`);
      lines.push(`${name} ${JSON.stringify(args)}`, withoutReasons(await answered(() => act(...args))));
    }
    const directories = [".ari", ".git"].filter((name) => fs.existsSync(join(root, name)));
    return plain([...lines, ...directories.flatMap((name) => filesUnder(root, name))].join("\n"));
  },
  times: () => inputLines((ms: number) => new Date(ms).toISOString()),
};
