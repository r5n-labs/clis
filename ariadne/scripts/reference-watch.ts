import { inputFile, loadSource, type Query } from "./reference-kit";

type Delivery = { delivered: number; failures: { cause: string; warning: string }[] } | null;
type Seen = { delivery: Delivery; due: boolean; interval: number; problem: string | null; signature: string };
type ScriptedPass = Partial<Seen> & { text: string; exitCode: number };
type Script = { passes: ScriptedPass[]; waits: Partial<Seen>[] };
type Refusal = Error & { _tag: string; exitCode: number; hint?: string };

const START_MS = Date.parse("2026-12-11T10:00:00.000Z");
const DEFAULT_INTERVAL_SECONDS = 60;
const EXIT_CODES = 0xff;
const OVER = "the script is over";

const watch = (name: string) => loadSource(`services/run-watch/${name}.ts`);

const isRefusal = (error: unknown): error is Refusal => error instanceof Error && "_tag" in error;

function next<T>(entries: T[]): T {
  const entry = entries.shift();
  if (entry === undefined) throw new Error(OVER);
  return entry;
}

async function played({ passes, waits }: Script): Promise<string[]> {
  const { watchLoop } = await watch("loop");
  const { readPassResult } = await watch("pass");
  const lines: string[] = [];
  const now = { interval: DEFAULT_INTERVAL_SECONDS, ms: 0 };
  let seen: Seen = { delivery: null, due: false, interval: now.interval, problem: null, signature: "initial" };
  const change = (entry: Partial<Seen>) => {
    seen = { ...seen, ...entry };
  };
  const deps = {
    clock: () => new Date(START_MS + now.ms).toISOString(),
    deliver: async () => {
      lines.push(`deliver at ${now.ms}`);
      return seen.delivery;
    },
    log: (line: string) => lines.push(`tell ${line}`),
    notificationsDue: () => seen.due,
    settings: () => {
      if (seen.problem === null) now.interval = seen.interval;
      return { intervalSeconds: now.interval, problem: seen.problem };
    },
    signature: async (diverged: boolean) => {
      lines.push(`look ${diverged}`);
      return seen.signature;
    },
    startPass: () => {
      const pass = next(passes);
      lines.push(`pass at ${now.ms}`);
      change(pass);
      return { result: Promise.resolve(readPassResult(pass.text, pass.exitCode)), stop: async () => undefined };
    },
    wait: async (ms: number) => {
      const entry = next(waits);
      lines.push(`wait ${ms}`);
      now.ms += ms;
      change(entry);
    },
  };
  try {
    const { report, watch: summary } = await watchLoop(deps);
    return [...lines, `ended ${JSON.stringify(summary)} ${report?.run ?? null}`];
  } catch (error) {
    if (isRefusal(error)) {
      const code = error.exitCode & EXIT_CODES;
      return [...lines, `refused ${error._tag} ${error.message} | ${error.hint ?? ""} | ${code}`];
    }
    if (error instanceof Error && error.message === OVER) return [...lines, "over"];
    throw error;
  }
}

async function placeOf(root: string) {
  const { canonical, runPaths } = await loadSource("services/run-queue/paths.ts");
  const whole = canonical(root);
  return { paths: await runPaths(whole), root: whole };
}

export const watchActs: Record<string, (root: string, word: string) => Promise<string>> = {
  delivers: async (root) => {
    const { deliverQueued } = await loadSource("services/run-notify/deliver.ts");
    const { notificationsDue } = await loadSource("services/run-notify/outbox.ts");
    const { systemClock } = await loadSource("services/clock.ts");
    const { readConfig } = await loadSource("services/store.ts");
    const { stableLine } = await loadSource("domain/json.ts");
    const place = await placeOf(root);
    const delivery = await deliverQueued({ clock: systemClock, config: readConfig(place.root), ...place });
    return stableLine({ delivery, due: notificationsDue(place.paths, Date.now()) });
  },
  watched: async (root, word) => {
    const { signatureLines } = await watch("signature");
    const lines = await signatureLines({ branch: "ari/integration", diverged: word !== "", ...(await placeOf(root)) });
    return `${lines.join("\n")}\n`;
  },
};

export const watchQueries: Record<string, Query> = {
  "watch-loop": async () => (await played(JSON.parse(inputFile(0)) as Script)).join("\n"),
  "watch-loops": async () => {
    const lines: string[] = [];
    for (const script of JSON.parse(inputFile(0)) as Script[]) lines.push(JSON.stringify(await played(script)));
    return lines.join("\n");
  },
};
