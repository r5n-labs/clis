import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { inputFile, loadSource, plain, type Query } from "./reference-kit";

type Fields = Record<string, unknown>;
type Act = [name: string, ...args: unknown[]];
type Step = (...args: never[]) => unknown;

const PERMISSIONS = 0o777;
const OCTAL = 8;
const FAILURE = { cause: "exit", warning: "run.notify exited 1" };
const PARSER_WORDS = /(?:JSON Parse error: |Unexpected end of JSON).*?(?=\); ari starts)/;
const NO_JSON = "JSON Parse error: <words>";

const notify = (name: string) => loadSource(`services/run-notify/${name}.ts`);

function report(fields: Fields): Fields {
  return {
    branch: "ari/integration",
    diverged: false,
    drafts: [],
    endedAt: null,
    kept: [],
    notOnBranch: [],
    reason: null,
    recovered: [],
    root: "/work/project",
    startedAt: "2026-12-11T10:00:00.000Z",
    state: "finished",
    tasks: [],
    tip: null,
    version: 1,
    waitingOn: [],
    warnings: [],
    workers: 1,
    ...fields,
  };
}

function task(fields: Fields): Fields {
  return {
    action: null,
    branch: null,
    changed: false,
    commit: null,
    costUsd: null,
    design: null,
    durationMs: 0,
    interruptedLog: null,
    log: null,
    reason: null,
    stage: null,
    tail: null,
    tokens: null,
    turnCount: 1,
    usageTurns: 0,
    worker: null,
    worktree: null,
    ...fields,
  };
}

function place(path: string, text: string | null): void {
  rmSync(path, { force: true });
  if (text === null) return;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

export const notifyQueries: Record<string, Query> = {
  "notify-delays": async () => {
    const { retryDelay } = await notify("outbox");
    return (JSON.parse(inputFile(0)) as number[]).map((attempts) => `${attempts} ${retryDelay(attempts)}`).join("\n");
  },
  "notify-outbox": async () => {
    const outboxes = await notify("outbox");
    const { runEvent } = await notify("events");
    const { notifyLogPath, notifyOutboxPath, pathsUnder } = await loadSource("services/run-queue/paths.ts");
    const { writeReport } = await loadSource("services/run-queue/report.ts");
    const paths = pathsUnder(join(process.cwd(), "common"), join(process.cwd(), "project"));
    const file = notifyOutboxPath(paths);
    let outbox = outboxes.emptyOutbox();
    let replaced: unknown[] = [];
    const opened = (run: string) => {
      const read = outboxes.readOutbox(paths, run);
      outbox = read.outbox;
      const warning = read.warning?.replace(PARSER_WORDS, NO_JSON) ?? null;
      return [warning, outboxes.readQueuedOutbox(paths) !== null];
    };
    const steps: Record<string, Step> = {
      due: (now: string, run: string | null) =>
        outboxes
          .dueEvents(outbox, Date.parse(now), run)
          .map(
            (entry: { event: { run: string; task: { id: string } | null } }) => entry.event.task?.id ?? entry.event.run,
          ),
      end: (fields: Fields, finished: string[]) => {
        replaced = outboxes.queueRun(outbox, runEvent(report({ ...fields, tasks: [] })), (id: string) =>
          finished.includes(id),
        );
        return replaced.length;
      },
      flush: async (now: string, run: string | null, fails: boolean[], saves: number) => {
        const sent: string[] = [];
        let left = saves;
        const send = async (event: unknown, heading: string) => {
          sent.push(`${heading} ${JSON.stringify(event)}`);
          return fails.shift() === true ? FAILURE : null;
        };
        const flushed = await outboxes.flushOutbox(
          outbox,
          send,
          () => now,
          run,
          () => {
            left -= 1;
            return left > 0;
          },
        );
        return [flushed.delivered, flushed.failure?.warning ?? null, ...sent];
      },
      forgets: (id: string) => outboxes.forgetStarted(outbox, id),
      log: (run: string) => place(notifyLogPath(paths, run), "[ari] something\n"),
      open: (text: string | null, run: string) => {
        place(file, text);
        return opened(run);
      },
      reopen: (run: string) => opened(run),
      report: (fields: Fields, tasks: Fields[]) => writeReport(paths, report({ ...fields, tasks: tasks.map(task) })),
      reports: (run: string, text: string) => place(join(paths.reports, `${run}.json`), text),
      task: (run: string, fields: Fields, fresh: boolean) =>
        outboxes.queueTask(outbox, report({ run }), task(fields), fresh),
      withdraw: (run: string) => outboxes.withdrawRun(outbox, run, replaced),
    };
    const lines: string[] = [];
    for (const [name, ...args] of JSON.parse(inputFile(0)) as Act[]) {
      const step = steps[name];
      if (step === undefined) throw new Error(`No act is named ${name}`);
      const given = (await step(...(args as never[]))) ?? null;
      const unwritten = outboxes.storeOutbox(paths, outbox);
      const mode = (statSync(file).mode & PERMISSIONS).toString(OCTAL);
      lines.push(
        plain(
          `${name} ${JSON.stringify(given)} ${unwritten} ${mode} ${JSON.stringify(JSON.parse(readFileSync(file, "utf8")))}`,
        ),
      );
    }
    return lines.join("\n");
  },
};
