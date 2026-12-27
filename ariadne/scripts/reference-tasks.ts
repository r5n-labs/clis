import fs from "node:fs";
import { join } from "node:path";
import { requireOwnHome } from "./own-home";
import { answersKeepTheirQuestion } from "./reference-answers";
import { approvalActs } from "./reference-approvals";
import { approveActs, prepareApprovals } from "./reference-approve";
import { type Act, guardActs, type Step, takeStep } from "./reference-guard";
import { hookActs } from "./reference-hook-events";
import { inputFile, loadSource, plain, type Query } from "./reference-kit";
import { loopActs } from "./reference-loop";
import { memoryActs, StandingDate, standAt } from "./reference-memory";
import { reviewActs } from "./reference-review-runs";
import { filesUnder, withoutReasons } from "./reference-store";

type Json = Record<string, unknown>;
type Task = { contract: Json & { id: string }; record: Json & { status: string } };
type Files = Map<string, string>;

const FIRST_TIME = "2026-01-05T10:00:00.000Z";
const STATE = ".git/ari";
const WATCHED = [".ari", STATE];
const OTHER_WORKTREES = ".d";
const RECORD_FILE = /(^|\/)\.ari\/tasks\/[^/]+\.json$/;
const DURATION = /(durationMs\\?":|timed out after ) ?\d+/g;
const SAMPLE_TOKEN = `gh${"p_"}${"A".repeat(36)}`;
const DIGEST_SHOWN = 12;
const GIT_COMMAND = "git ";
const RUN_VARIABLE = "ARI_RUN";
const LEDGER = /^\.git\/ari\/run\/(logs|turns)(\/|\b)/;
const TEMPORARY = /\b(ari-(?:base|verdicts)-)[A-Za-z0-9]{6}/g;
const COMMAND_STEPS = ["ari", "pictured", "usage"];
const UNFINISHED_FILE = /\/\.(?:\d+\.|ari-)[0-9a-f-]{36}\.tmp/g;

const timeless = (text: string): string =>
  text
    .replaceAll(DURATION, (_, mark: string) => `${mark}0`)
    .replaceAll(SAMPLE_TOKEN, "<token>")
    .replaceAll(TEMPORARY, "$1<x>")
    .replaceAll(UNFINISHED_FILE, "/.<tmp>");
const now = (): string => new Date().toISOString();

function filesOf(root: string, paths: readonly string[]): string[] {
  return paths
    .filter((path) => fs.existsSync(join(root, path)))
    .flatMap((path) => filesUnder(root, path))
    .filter((line) => !LEDGER.test(line));
}

function watched(root: string): Files {
  const others = `${root}${OTHER_WORKTREES}`;
  const names = fs.existsSync(others) ? fs.readdirSync(others).sort() : [];
  const lines = [
    ...filesOf(root, [...WATCHED, ...names.map((name) => `.git/worktrees/${name}/ari`)]),
    ...filesOf(
      others,
      names.map((name) => `${name}/.ari`),
    ),
  ];
  return new Map(lines.map((line) => [line.slice(0, line.indexOf(" ")), timeless(line.slice(line.indexOf(" ") + 1))]));
}

function membersOf(shown: string | undefined): Json | null {
  if (shown === undefined) return {};
  try {
    return JSON.parse(JSON.parse(shown.slice(shown.indexOf(" ") + 1)));
  } catch {
    return null;
  }
}

async function changes(before: Files, after: Files): Promise<string[]> {
  const { sha256Hex } = await loadSource("domain/hash.ts");
  const gone = [...before.keys()].filter((path) => !after.has(path)).map((path) => `gone ${path}`);
  const changed = [...after].filter(([path, shown]) => before.get(path) !== shown);
  const lines = changed.map(([path, shown]) => {
    const [known, members] = [membersOf(before.get(path)), membersOf(shown)];
    if (!RECORD_FILE.test(path) || members === null) return `${path} ${shown}`;
    const own = Object.entries(members).filter(([key, value]) => {
      return JSON.stringify(value) !== JSON.stringify(known?.[key]);
    });
    const text = JSON.parse(shown.slice(shown.indexOf(" ") + 1));
    const digest = sha256Hex(text).slice(0, DIGEST_SHOWN);
    return `${path} ${shown.slice(0, shown.indexOf(" "))} ${digest} ${JSON.stringify(Object.fromEntries(own))}`;
  });
  return [...gone, ...lines];
}

async function recordTold(): Promise<(record: Json) => string[]> {
  const { sha256Hex } = await loadSource("domain/hash.ts");
  const { stableStringify } = await loadSource("domain/json.ts");
  return (record) => [
    String(record.id),
    String(record.status),
    sha256Hex(timeless(stableStringify(record))).slice(0, DIGEST_SHOWN),
  ];
}

async function taskActs(root: string): Promise<Record<string, Act>> {
  const workflow = await loadSource("services/workflow.ts");
  const gates = await loadSource("services/gates.ts");
  const store = await loadSource("services/store.ts");
  const repo = await loadSource("services/repo.ts");
  const packs = await loadSource("domain/packs.ts");
  const { start } = await loadSource("domain/record.ts");
  const { hashContract } = await loadSource("domain/contract.ts");
  const { decisionSigner } = await loadSource("services/decisions/recording.ts");
  const { grantTrust, trustStatus } = await loadSource("services/trust/status.ts");
  const state = join(root, STATE);
  const toldRecord = await recordTold();
  const told = ({ record }: Task) => toldRecord(record);
  const signer = (id: string, signs: boolean) => (signs ? decisionSigner(root, id) : null);
  return {
    addNote: async (text, byRun) => told(await workflow.addNote(root, text, { byRun })),
    amendTask: async (id, reason, onto, signs) => {
      const options = { onto: onto ?? undefined, signer: await signer(id, signs) };
      return told(await workflow.amendTask(root, id, reason, options));
    },
    appendJournal: (event) => store.appendJournal(state, event),
    approveStage: async (id, by, signs) =>
      told(await workflow.approveStage(root, id, by, { signer: await signer(id, signs) })),
    at: (time: string) => standAt(time),
    begin: async (id) => {
      const config = store.readConfig(root);
      const { contractText, task } = store.readTask(root, id, config);
      const pack = packs.resolvePack(task.contract.pack, store.listProjectPacks(root));
      const base = await repo.headCommit(root);
      const frozen = {
        contractHash: hashContract(contractText),
        gatesHash: packs.gatesHash(pack, config),
        lockHashes: await repo.fileHashes(root, task.contract.lock),
        stageTestHashes: await gates.scopedTestHashes(root, config, task.contract),
      };
      store.updateRecord(root, state, id, (record: Json) => start(record, base, frozen, now()));
      store.writeActive(state, { since: now(), task: id });
    },
    blockTask: async (id, reason, byRun) => {
      const blocked = await workflow.blockTask(root, id, reason, { byRun });
      return [told(blocked), blocked.withheld];
    },
    checkActive: async () => {
      const { task, ...check } = await workflow.checkActive(root);
      return { ...check, task: told(task) };
    },
    completeStage: async (task, successOnly) => {
      const options = { successOnly, task: task ?? undefined };
      const { task: own, ...completion } = await workflow.completeStage(root, options);
      return { ...completion, task: told(own) };
    },
    createTask: async (title, options: Json) => {
      const { task, ...created } = await workflow.createTask(root, title, options);
      return { ...created, contract: task.contract, task: told(task) };
    },
    frozenInputsChanged: (id) => workflow.frozenInputsChanged(root, id),
    listTasks: async (filter: Json) => {
      const { invalid, tasks } = await workflow.listTasks(root, filter);
      return { invalid, tasks: tasks.map(told) };
    },
    readyTask: async (id) => told(await workflow.readyTask(root, id)),
    resolveTask: async (id, answer, signs) => {
      const { knowledgeId, task } = await workflow.resolveTask(root, id, answer, { signer: await signer(id, signs) });
      return { knowledgeId, task: told(task) };
    },
    showTask: async (id) => {
      const { task, ...view } = await workflow.showTask(root, id);
      return { ...view, task: told(task) };
    },
    startTask: async (id) => {
      const { task, ...started } = await workflow.startTask(root, id);
      return { ...started, task: told(task) };
    },
    trust: () => {
      const config = store.readConfig(root);
      grantTrust(root, config, trustStatus(root, config));
    },
  };
}

async function documentActs(root: string): Promise<Record<string, Act>> {
  const documents = await loadSource("services/documents.ts");
  const { next, showTask } = await loadSource("services/workflow.ts");
  const { taskNotes, taskNotesListing } = await loadSource("services/task-notes.ts");
  const { saveSnapshot } = await loadSource("services/snapshots/save.ts");

  return {
    blockDocument: async (id, reason) => JSON.stringify(await documents.blockDocument(root, id, reason)),
    checkDocument: async () => {
      const { data, failed } = await documents.checkDocument(root);
      return [failed, JSON.stringify(data)];
    },
    contextDocument: async (id, budget) => {
      const options = { budget: budget === null ? undefined : Number(budget), id: id ?? undefined };
      return JSON.stringify(await documents.contextDocument(root, options));
    },
    listDocument: async (filter: Json) => JSON.stringify(await documents.listDocument(root, filter)),
    newTaskDocument: async (input: Json) =>
      JSON.stringify(await documents.newTaskDocument(root, { scope: [], ...input })),
    noteDocument: async (input: Json, text) =>
      JSON.stringify(await documents.noteDocument(root, { global: false, ...input, readText: async () => text })),
    next: async () => JSON.stringify(await next(root)),
    notesDocument: async (id) => JSON.stringify(await taskNotes(root, id)),
    notesListing: async () => JSON.stringify(await taskNotesListing(root)),
    parseStatuses: (values) => documents.parseStatuses(values),
    readyDocument: async (id) => JSON.stringify(await documents.readyDocument(root, id)),
    run: (id) => {
      if (id === null) delete process.env[RUN_VARIABLE];
      else process.env[RUN_VARIABLE] = id;
    },
    saveSnapshot: async (options: Json) => JSON.stringify(await saveSnapshot(root, options)),
    startDocument: async (id) => JSON.stringify(await documents.startDocument(root, id)),
    startDraftDocument: async (id) => JSON.stringify(await documents.startDraftDocument(root, id)),
    viewDocument: async (id) => JSON.stringify(await showTask(root, id)),
  };
}

async function actsIn(root: string): Promise<Record<string, Act>> {
  const told = await recordTold();
  const groups = [
    guardActs,
    memoryActs,
    taskActs,
    documentActs,
    reviewActs,
    hookActs,
    (place: string) => approvalActs(place, told),
    (place: string) => loopActs(place, timeless),
    approveActs,
  ];
  return Object.assign({}, ...(await Promise.all(groups.map((acts) => acts(root)))));
}

export const taskQueries: Record<string, Query> = {
  tasks: async () => {
    requireOwnHome(process.cwd());
    globalThis.Date = StandingDate as DateConstructor;
    standAt(FIRST_TIME);
    const root = join(process.cwd(), "typescript");
    let place = root;
    const enter: Act = (name) => {
      place = name === null ? root : join(`${root}${OTHER_WORKTREES}`, name);
    };
    const lines: string[] = [];
    let before = watched(root);
    const steps = JSON.parse(inputFile(0)) as Step[];
    if (steps.some(([name]) => COMMAND_STEPS.includes(String(name)))) await prepareApprovals();
    await answersKeepTheirQuestion();
    for (const step of steps) {
      const told: string[] = [];
      await takeStep(step, { ...(await actsIn(place)), in: enter }, told);
      const isCommand = (line: string) => line.startsWith(GIT_COMMAND);
      lines.push(...told.filter((line) => !isCommand(line)), ...told.filter(isCommand).sort());
      const after = watched(root);
      lines.push(...(await changes(before, after)));
      before = after;
    }
    return withoutReasons(timeless(plain(lines.join("\n")))).replaceAll("<dir>/typescript", "<root>");
  },
};
