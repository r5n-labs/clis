import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnAri } from "./cli";
import type { TestRepo } from "./git-repo";
import { type QueueAgent, type QueueReport, queueAgent, runDirectory } from "./run-queue";

export type Marker =
  | { kind: "start"; id: string; running: number; ppid: number; cwd: string }
  | { kind: "end"; id: string }
  | { kind: "saw"; id: string; other: string }
  | { kind: "missed"; id: string; other: string };
export type WorkersRun = { child: Bun.Subprocess<"ignore", "pipe", "pipe">; pid: number };

export const WAIT_POLLS = 200;
export const POLL_SECONDS = 0.1;
export const PAUSE_SECONDS = 1;

const POLL_MS = 50;
const POLLS = 600;

export function markerLog(repo: TestRepo): string {
  return join(repo.parent, "markers.log");
}

export function fixtureFile(repo: TestRepo, name: string): string {
  return join(repo.parent, name);
}

export function workersAgent(repo: TestRepo, body: string): QueueAgent {
  const log = markerLog(repo);
  const prelude = [
    `log='${log}'`,
    'touch "$log"',
    'started() { running=$(( $(grep -c "^start " "$log") - $(grep -c "^end " "$log") + 1 )); echo "start $id $running $PPID $PWD" >> "$log"; }',
    'ended() { echo "end $id" >> "$log"; }',
    `await_file() { n=0; until [ -e "$1" ] || [ $n -ge ${WAIT_POLLS} ]; do sleep ${POLL_SECONDS}; n=$((n+1)); done; [ -e "$1" ]; }`,
    `await_start() { n=0; until grep -q "^start $1 " "$log" || [ $n -ge ${WAIT_POLLS} ]; do sleep ${POLL_SECONDS}; n=$((n+1)); done; if grep -q "^start $1 " "$log"; then echo "saw $id $1" >> "$log"; else echo "missed $id $1" >> "$log"; fi; }`,
    'write_own() { mkdir -p "$id" && echo done > "$id/file.txt"; }',
  ].join("\n");
  return queueAgent(repo, `${prelude}\n${body}`);
}

export function markers(repo: TestRepo): Marker[] {
  const log = markerLog(repo);
  if (!existsSync(log)) return [];
  return readFileSync(log, "utf8")
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line): Marker => {
      const [kind = "", id = "", ...rest] = line.split(" ");
      if (kind === "start") {
        const [running = "0", ppid = "0", ...cwd] = rest;
        return { cwd: cwd.join(" "), id, kind, ppid: Number(ppid), running: Number(running) };
      }
      if (kind === "saw" || kind === "missed") return { id, kind, other: rest[0] ?? "" };
      return { id, kind: "end" };
    });
}

export function starts(repo: TestRepo, id?: string): Extract<Marker, { kind: "start" }>[] {
  return markers(repo).filter(
    (marker): marker is Extract<Marker, { kind: "start" }> =>
      marker.kind === "start" && (id === undefined || marker.id === id),
  );
}

export function indexOf(repo: TestRepo, kind: Marker["kind"], id: string): number {
  return markers(repo).findIndex((marker) => marker.kind === kind && marker.id === id);
}

export function sawEachOther(repo: TestRepo, left: string, right: string): boolean {
  const all = markers(repo);
  const saw = (id: string, other: string): boolean =>
    all.some((marker) => marker.kind === "saw" && marker.id === id && marker.other === other);
  return saw(left, right) && saw(right, left);
}

export function overlapped(repo: TestRepo, left: string, right: string): boolean {
  const all = markers(repo);
  const span = (id: string): [number, number] => [
    all.findIndex((marker) => marker.kind === "start" && marker.id === id),
    all.findIndex((marker) => marker.kind === "end" && marker.id === id),
  ];
  const [leftStart, leftEnd] = span(left);
  const [rightStart, rightEnd] = span(right);
  return (leftStart < rightStart && rightStart < leftEnd) || (rightStart < leftStart && leftStart < rightEnd);
}

export function countingCheck(repo: TestRepo, id: string, path = `${id}/file.txt`): string {
  return `echo run >> '${counterFile(repo, id)}' && ls ${path}`;
}

export function counterFile(repo: TestRepo, id: string): string {
  return join(repo.parent, `${id}-checks.log`);
}

export function counted(repo: TestRepo, id: string): number {
  const file = counterFile(repo, id);
  return existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).length : 0;
}

export function startWorkers(repo: TestRepo, args: readonly string[]): WorkersRun {
  const child = spawnAri(repo, ["run", "--all", ...args]);
  return { child, pid: child.pid };
}

export async function finished(run: WorkersRun): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  const [stdout, stderr] = await Promise.all([
    new Response(run.child.stdout).text(),
    new Response(run.child.stderr).text(),
  ]);
  return { exitCode: await run.child.exited, stderr, stdout };
}

export async function waitFor(condition: () => boolean, what: string, polls = POLLS): Promise<void> {
  for (let poll = 0; poll < polls; poll++) {
    if (condition()) return;
    await Bun.sleep(POLL_MS);
  }
  throw new Error(`timed out waiting for ${what}`);
}

export function newestReport(repo: TestRepo): QueueReport | null {
  const reports = join(runDirectory(repo), "reports");
  if (!existsSync(reports)) return null;
  const newest = readdirSync(reports).sort().at(-1);
  if (newest === undefined) return null;
  try {
    return JSON.parse(readFileSync(join(reports, newest), "utf8")) as QueueReport;
  } catch {
    return null;
  }
}

export function adoptedInNewestReport(repo: TestRepo, id: string): boolean {
  return newestReport(repo)?.recovered.some((entry) => entry.id === id && entry.kind === "adopted") ?? false;
}

export function workersDirectory(repo: TestRepo): string {
  return join(runDirectory(repo), "workers");
}
