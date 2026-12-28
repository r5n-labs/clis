import { join } from "node:path";
import { NO_NETWORK, unframed } from "./reference-cli";
import { inputFile, loadSource, plain, type Query, sourceRoot } from "./reference-kit";

type Json = Record<string, unknown>;
type Look = [mode: "all" | "base" | "local", ref?: string];
type Asked = { directory: string; looks: Look[] };
type Version = { commit: string; record: Json };
type Gates = { config: Json; packs: Json[] };
type Snapshot = { contractText: string; task: { contract: Json & { pack: string }; record: Json } };
type Line = [label: string, ask: () => unknown];

const DIGEST_SHOWN = 12;
const DURATION = /after \d+\.\d s/g;
const LIMIT_REACHED = /(?<=timed out after )\d+ ms/g;
const HASH = /[0-9a-f]{40,}/g;
const FILE_WORDS = /(?<= is not valid JSON \()(.*?)(?=\)")/g;
const PARSER_WORDS = /(?<=JSON Parse error: )(.*?)(?=" \| |$)/gm;

async function modules() {
  return {
    ...(await loadSource("domain/config.ts")),
    ...(await loadSource("domain/hash.ts")),
    ...(await loadSource("domain/json.ts")),
    ...(await loadSource("domain/packs.ts")),
    ...(await loadSource("services/finished-gates.ts")),
    ...(await loadSource("services/repo.ts")),
    ...(await loadSource("services/store.ts")),
    ...(await loadSource("services/verify/authority.ts")),
    ...(await loadSource("services/verify/config-changes.ts")),
    ...(await loadSource("services/verify/deleted.ts")),
    ...(await loadSource("services/verify/local.ts")),
    ...(await loadSource("services/verify/ref-config.ts")),
    ...(await loadSource("services/verify/reference.ts")),
    ...(await loadSource("services/verify/selection.ts")),
    ...(await loadSource("services/verify/stage-contract.ts")),
  };
}

type Modules = Awaited<ReturnType<typeof modules>>;

async function told(own: Modules, ask: () => unknown): Promise<string> {
  try {
    const answer = await ask();
    return answer === undefined ? "ok nothing" : `ok ${own.stableLine(answer).trimEnd()}`;
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    const { _tag, hint, message } = error as Error & { _tag?: string; hint?: string };
    return `refused ${_tag ?? "Error"} ${JSON.stringify(message)} | ${JSON.stringify(hint ?? "")}`;
  }
}

function windowOf(own: Modules, root: string, head: string, [mode, ref]: Look) {
  if (mode === "all") return own.allWindow(head);
  return mode === "base" ? own.baseWindow(root, ref, head) : own.localWindow(root, head);
}

function selectedBy(own: Modules, root: string, window: Json, readable: Map<string, unknown>): Promise<string[]> {
  if (window.mode === "all") return own.doneIds(root, window.head, readable);
  return window.mode === "base" ? own.changedTaskIds(root, window, readable) : own.localIds(root, window, readable);
}

function readableTasks(own: Modules, root: string, config: Json): Map<string, Snapshot> {
  const found = new Map<string, Snapshot>();
  for (const id of own.taskIds(root)) {
    try {
      found.set(id, own.readTask(root, id, config));
    } catch {}
  }
  return found;
}

function taskLines(own: Modules, context: Json & Gates, id: string, snapshot: Snapshot, history: Json): Line[] {
  const { contractText, task } = snapshot;
  const { record } = task;
  const { root, window } = context;
  const digest = (value: unknown) =>
    value === null ? null : own.sha256Hex(own.stableStringify(value)).slice(0, DIGEST_SHOWN);
  const version = (value: Version | null) => (value === null ? null : [value.commit, digest(value.record)]);
  const pair = (value: (Json & { commit: string; config: Json }) | null) =>
    value === null ? null : [value.commit, own.gatesHash(value.pack, value.config)];
  const gates = ({ exact, pack }: Json) => [exact, digest(pack)];
  const { authority, finish, settled, started, versions } = history as Record<string, never>;
  const commits = [authority, started, finish].map((one: Version | null) => one?.commit ?? null);
  const load = (commit: string) => own.gatesOf(context, commit, task.contract.pack);
  const times = [...(record.evidence as Json[]), ...(record.approvals as Json[])].map(({ at }) => at);
  return [
    [
      "history",
      () => ({
        ...history,
        authority: version(authority),
        finish: version(finish),
        forkRecord: digest(history.forkRecord),
        settled: version(settled),
        started: version(started),
        versions: (versions as Version[]).map(version),
      }),
    ],
    ["problems", () => own.continuityProblems(context, history, record, { parsed: task.contract, text: contractText })],
    ["notes only", () => own.isNotesOnly(window, history, record, contractText)],
    ["pushed squash", () => own.isPushedSquash(root, window, history.commits)],
    [
      "gates",
      async () => {
        const { exact, fallback, fork, pack, pairs } = await own.referenceGates(context, history, task);
        return { exact: pair(exact), fallback: pair(fallback), fork: digest(fork), pack, pairs: pairs.map(pair) };
      },
    ],
    ["today's gates", async () => gates(await own.finishedGates(task, context, commits, load))],
    ["stored gates", async () => gates(await own.finishedGates(task, null, commits, load))],
    ["artifacts", () => own.artifactsAt(context, window.head, task.contract.pack, id)],
    ...times.map((at): Line => {
      return [
        `contract at ${at}`,
        async () => {
          const { contract, ...found } = await own.contractWhenPassed(context, history, record, at);
          return contract === undefined ? found : { ...found, contract: digest(contract) };
        },
      ];
    }),
  ];
}

async function lookAt(own: Modules, root: string, look: Look): Promise<string[]> {
  const lines: string[] = [];
  const add = async (label: string, ask: () => unknown): Promise<boolean> => {
    const line = await told(own, ask);
    lines.push(`${label}: ${line}`);
    return line.startsWith("ok");
  };
  const [mode, ref = null] = look;
  const head = await own.headCommit(root);
  let window: Json & { commits: Set<string> | null; policy: string[] } = own.allWindow(head);
  const opened = await add("window", async () => {
    window = await windowOf(own, root, head, look);
    return { ...window, commits: window.commits === null ? null : [...window.commits].sort() };
  });
  if (!opened) return lines;
  const command = mode === "base" ? `ari verify --base ${ref}` : "ari verify";
  await add("policy", () => own.rangePolicy(root, window.policy, { command, ref }));
  await add("signers", () => own.rangeSigners(root, window.policy));
  await add("places", async () => [...(await own.startPositions(root, window))].sort());
  await add("configuration", () => own.configChanges(root, window));
  let config: Json = {};
  const configured = await add("settings", () => {
    config = own.readConfig(root);
  });
  if (!configured) return lines;
  let packs: Json[] = [];
  const packed = await add("packs", () => {
    packs = own.availablePacks(own.listProjectPacks(root));
  });
  if (!packed) return lines;
  const context = { config, gates: new Map(), packs, root, window };
  const snapshots = readableTasks(own, root, config);
  const readable = new Map([...snapshots].map(([id, { task }]) => [id, task]));
  let selected: string[] = [];
  await add("selected", async () => {
    selected = await selectedBy(own, root, window, readable);
    return selected;
  });
  const histories = new Map<string, Json>();
  for (const [id, snapshot] of snapshots) {
    const read = await add(`${id} read`, async () => {
      histories.set(id, await own.taskHistory(root, window, snapshot.task.record));
    });
    const history = histories.get(id);
    if (!read || history === undefined) continue;
    for (const [label, ask] of taskLines(own, context, id, snapshot, history)) await add(`${id} ${label}`, ask);
  }
  await add("lost", async () => {
    const known = new Map([...histories].filter(([id]) => selected.includes(id)));
    return [...(await own.lostDoneTasks(context, selected, known))];
  });
  return lines;
}

function shown(lines: string[]): string {
  return plain(lines.join("\n")).replaceAll(HASH, (hash) => hash.slice(0, DIGEST_SHOWN));
}

async function histories(): Promise<string> {
  const own = await modules();
  const lines: string[] = [];
  for (const { directory, looks } of JSON.parse(inputFile(0)) as Asked[]) {
    const root = join(process.cwd(), directory);
    for (const look of looks) {
      const found = await lookAt(own, root, look);
      lines.push(...found.map((line) => `${directory} ${look.join(" ")}: ${line}`));
    }
  }
  return shown(lines).replaceAll(PARSER_WORDS, "<words>");
}

async function reports(): Promise<string> {
  const own = await modules();
  const { verify } = await loadSource("services/verify.ts");
  const lines: string[] = [];
  for (const { directory, looks } of JSON.parse(inputFile(0)) as Asked[]) {
    for (const [kind, ref] of looks) {
      const text = async () => JSON.stringify(await verify(join(process.cwd(), directory), { kind, ref }));
      lines.push(await told(own, text));
    }
  }
  return shown(lines);
}

async function runs(): Promise<string> {
  const own = await modules();
  const { verify } = await loadSource("services/verify.ts");
  const lines: string[] = [];
  for (const { directory, looks } of JSON.parse(inputFile(0)) as Asked[]) {
    for (const [kind, ref] of looks) {
      const place = `${directory} ${(ref === undefined ? [kind] : [kind, ref]).join(" ")}`;
      const notify = (message: string) => {
        lines.push(`${place} told: ${JSON.stringify(message)}`);
      };
      let report: Json & { configChanges: Json[]; tasks: Json[]; uncovered: Json[] } = {} as never;
      const line = await told(own, async () => {
        report = await verify(join(process.cwd(), directory), { kind, ref }, { notify });
      });
      if (!line.startsWith("ok")) {
        lines.push(`${place}: ${line}`);
        continue;
      }
      const { configChanges, tasks, uncovered, ...rest } = report;
      lines.push(`${place}: ${JSON.stringify(rest)}`);
      for (const task of tasks) lines.push(`${place} task: ${JSON.stringify(task)}`);
      for (const change of configChanges) lines.push(`${place} configuration: ${JSON.stringify(change)}`);
      for (const change of uncovered) lines.push(`${place} uncovered: ${JSON.stringify(change)}`);
    }
  }
  return withoutMachine(shown(lines));
}

function withoutMachine(text: string): string {
  const timeless = text.replaceAll(LIMIT_REACHED, "<time>").replaceAll(DURATION, "after <time>");
  return timeless.replaceAll(FILE_WORDS, "<words>").replaceAll(PARSER_WORDS, "<words>");
}

function commands(): string {
  const { calls, directory } = JSON.parse(inputFile(0)) as { calls: string[][]; directory: string };
  const program = ["bun", "--no-env-file", "--config=/dev/null", "--preload", NO_NETWORK, join(sourceRoot, "cli.ts")];
  const texts = calls.map((words) => {
    const cwd = join(process.cwd(), directory);
    const env = { ...process.env, ARI_UPDATE_CHECK: "0" };
    const { exitCode, stderr, stdout } = Bun.spawnSync([...program, "verify", ...words], { cwd, env });
    return `verify ${words.join(" ")}\nexit ${exitCode}\n${stdout}--- stderr\n${unframed(stderr.toString())}`;
  });
  return withoutMachine(plain(texts.join("\n")));
}

async function tails(): Promise<string> {
  const { failingRuns } = await loadSource("services/verify/reproduce.ts");
  const outcome = { command: "true", durationMs: 1, exitCode: 1, outputSha256: "", timedOut: false };
  const texts = JSON.parse(inputFile(0)) as string[];
  return texts
    .map((outputTail) => {
      const [run] = failingRuns([{ ...outcome, expect: "pass", name: "works", ok: false, outputTail }]);
      return plain(JSON.stringify(run.outputTail));
    })
    .join("\n");
}

export const verifyQueries: Record<string, Query> = {
  "verify-command": commands,
  "verify-history": histories,
  "verify-report": reports,
  "verify-run": runs,
  "verify-tails": tails,
};
