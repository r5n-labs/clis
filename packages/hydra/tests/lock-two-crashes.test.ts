import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Subprocess } from "bun";
import { PID_FILE } from "../src/providers/processes";
import { RUNNER_LOCK_FILE } from "../src/providers/runner-lock";
import { supervisorDirectory } from "../src/supervisor/lock";
import { type BreakerKind, crashedBreaker } from "./helpers/breaker";

const CONTENDER = join(import.meta.dir, "fixtures/lock-contender.ts");
const FIRST = "first";
const SECOND = "second";
const PAUSES = "guard,lock";
const STALL_READS = 4;
const POLL_MS = 5;
const SCENARIO_TIMEOUT_MS = 30_000;
const TEST_TIMEOUT_MS = 60_000;

type Contender = typeof FIRST | typeof SECOND;

type Step = { readonly name: Contender; readonly point: string; readonly release: string; readonly until: string };

type Outcome = { readonly held: string[]; readonly overlap: string | null; readonly refused: string[] };

const STEPS: readonly Step[] = [
  { name: FIRST, point: "guard", release: "guard.go", until: "guard" },
  { name: SECOND, point: "guard", release: "guard.go", until: "lock" },
  { name: FIRST, point: "lock", release: "lock.go", until: "lock" },
  { name: SECOND, point: "lock", release: "lock.go", until: "held" },
  { name: FIRST, point: "in", release: "release", until: "held" },
  { name: SECOND, point: "in", release: "release", until: "held" },
];

const roots: string[] = [];
const started: Subprocess[] = [];

afterEach(() => {
  for (const child of started.splice(0)) child.kill("SIGKILL");
  for (const root of roots.splice(0)) rmSync(root, { force: true, recursive: true });
});

function scratch(): { control: string; locks: string } {
  const root = mkdtempSync(join(tmpdir(), "hydra-two-crashes-"));
  roots.push(root);
  const control = join(root, "control");
  const locks = join(root, "locks");
  mkdirSync(control);
  mkdirSync(locks);
  return { control, locks };
}

function exitedPid(): number {
  return Bun.spawnSync(["true"]).pid;
}

function other(name: Contender): Contender {
  return name === FIRST ? SECOND : FIRST;
}

function reached(control: string, name: Contender, point: string): boolean {
  return existsSync(join(control, `${name}.${point}`));
}

function finished(control: string, name: Contender): boolean {
  return reached(control, name, "done") || reached(control, name, "refused");
}

function reads(control: string, name: Contender): number {
  const path = join(control, `${name}.reads`);
  return existsSync(path) ? readFileSync(path, "utf8").length : 0;
}

function progressed(control: string, step: Step, baseline: number): boolean {
  const next = other(step.name);
  return (
    reached(control, next, step.until) ||
    reached(control, next, "held") ||
    finished(control, next) ||
    reads(control, next) - baseline >= STALL_READS
  );
}

async function interleave(control: string): Promise<void> {
  const baselines = new Map<Step, number>();
  const deadline = Date.now() + SCENARIO_TIMEOUT_MS;
  while (!(finished(control, FIRST) && finished(control, SECOND))) {
    if (Date.now() > deadline) throw new Error(`The contenders stalled: ${readdirSync(control).sort().join(", ")}`);
    for (const step of STEPS) {
      if (!reached(control, step.name, step.point) || reached(control, step.name, step.release)) continue;
      const baseline = baselines.get(step) ?? reads(control, other(step.name));
      baselines.set(step, baseline);
      if (progressed(control, step, baseline)) writeFileSync(join(control, `${step.name}.${step.release}`), "");
    }
    await Bun.sleep(POLL_MS);
  }
}

async function contend(kind: BreakerKind, directory: string, control: string): Promise<Outcome> {
  const contenders = [FIRST, SECOND].map((name) => {
    const child = Bun.spawn([process.execPath, CONTENDER, kind, directory, control, name, PAUSES], {
      stderr: "inherit",
      stdout: "ignore",
    });
    started.push(child);
    return child;
  });
  await interleave(control);
  expect(await Promise.all(contenders.map((child) => child.exited))).toEqual([0, 0]);
  const marked = (suffix: string) => readdirSync(control).filter((entry) => entry.endsWith(`.${suffix}`));
  const overlap = marked("overlap").map((entry) => readFileSync(join(control, entry), "utf8"));
  return {
    held: marked("held").sort(),
    overlap: overlap[0] ?? null,
    refused: marked("refused").map((entry) => readFileSync(join(control, entry), "utf8")),
  };
}

describe("two contenders after a holder and a breaker died", () => {
  test(
    "hold the runner lock one at a time and leave nothing beside it",
    async () => {
      const { control, locks } = scratch();
      writeFileSync(join(locks, RUNNER_LOCK_FILE), `${exitedPid()}\nabandoned\n`);
      await crashedBreaker("runner", locks);
      expect(readdirSync(locks)).toHaveLength(2);

      const outcome = await contend("runner", locks, control);

      expect(outcome).toEqual({ held: [`${FIRST}.held`, `${SECOND}.held`], overlap: null, refused: [] });
      expect(readdirSync(locks)).toEqual([]);
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "leave exactly one supervisor holding its pid file while the other refuses",
    async () => {
      const { control, locks } = scratch();
      const directory = supervisorDirectory(locks);
      mkdirSync(directory);
      writeFileSync(join(directory, PID_FILE), String(exitedPid()));
      await crashedBreaker("supervisor", locks);
      expect(readdirSync(directory)).toHaveLength(2);

      const outcome = await contend("supervisor", locks, control);

      expect(outcome).toMatchObject({ overlap: null, refused: ["SupervisorRunning"] });
      expect(outcome.held).toHaveLength(1);
      expect(readdirSync(directory)).toEqual([]);
    },
    TEST_TIMEOUT_MS,
  );
});
