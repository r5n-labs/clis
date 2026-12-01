import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { dirname, join } from "node:path";
import { Exit } from "@r5n/cli-core";
import { array, object } from "banditypes";
import { readJson } from "../config/loader";
import { record, textValue } from "../config/validation";
import { CACHE_VERSION, JSON_INDENT } from "../constants";
import type { Evaluation } from "../domain/evaluation";
import type { ReviewItem } from "../domain/review-plan";
import { parseAnswer } from "../providers/systemone/schemas";
import { writeCompactJson } from "./compact-json";

const HASH_PATTERN = /^[a-f0-9]{64}$/;
const PRIVATE_MODE = 0o600;
const DIRECTORY_MODE = 0o700;
const RELEASE_SIGNALS = ["SIGINT", "SIGTERM"] as const;
const LOCKED_HINT = "If a previous run was terminated, verify it is no longer running before removing run.lock";
const RECLAIMING_HINT =
  "Another Argus process is replacing a stale run.lock; retry, or remove run.lock.reclaim if no Argus process is running";

function errorCode(error: unknown): unknown {
  return error instanceof Error && "code" in error ? error.code : undefined;
}

function processExists(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return errorCode(error) !== "ESRCH";
  }
}

function isStaleLock(path: string): boolean {
  try {
    const owner = record(JSON.parse(readFileSync(path, "utf8")), "cache lock");
    return owner.host === hostname() && Number.isSafeInteger(owner.pid) && !processExists(Number(owner.pid));
  } catch {
    return false;
  }
}

function createLock(path: string, owner: string): boolean {
  try {
    writeFileSync(path, owner, { flag: "wx", mode: PRIVATE_MODE });
    return true;
  } catch (error) {
    if (errorCode(error) === "EEXIST") return false;
    throw new Exit(
      `Cannot create Argus cache lock: ${path}`,
      "Check permissions and free space in the cache directory",
      1,
      { cause: error },
    );
  }
}

function holdsLock(path: string, owner: string): boolean {
  try {
    return readFileSync(path, "utf8") === owner;
  } catch (error) {
    if (errorCode(error) === "ENOENT") return false;
    throw error;
  }
}

function replaceStaleLock(path: string, owner: string): boolean {
  if (!isStaleLock(path)) return false;
  const guard = `${path}.reclaim`;
  if (!createLock(guard, owner)) throw new Exit(`Argus cache is locked: ${path}`, RECLAIMING_HINT);
  try {
    if (!isStaleLock(path)) return createLock(path, owner);
    const retired = `${path}.${crypto.randomUUID()}.stale`;
    try {
      renameSync(path, retired);
    } catch (error) {
      if (errorCode(error) === "ENOENT") return createLock(path, owner);
      throw error;
    }
    unlinkSync(retired);
    console.error(`Removed stale Argus cache lock left by a terminated process: ${path}`);
    return createLock(path, owner);
  } finally {
    unlinkSync(guard);
  }
}

export type JsonLayout = "pretty" | "compact";

export function writeJson(path: string, value: unknown, layout: JsonLayout = "pretty"): void {
  mkdirSync(dirname(path), { recursive: true, mode: DIRECTORY_MODE });
  const temporary = `${path}.${crypto.randomUUID()}.tmp`;
  try {
    if (layout === "compact") writeCompactJson(temporary, value, PRIVATE_MODE);
    else writeFileSync(temporary, `${JSON.stringify(value, null, JSON_INDENT)}\n`, { flag: "wx", mode: PRIVATE_MODE });
    renameSync(temporary, path);
  } finally {
    if (existsSync(temporary)) unlinkSync(temporary);
  }
}

export class EvaluationStore {
  private recovered = new Map<string, Evaluation>();
  constructor(readonly directory: string) {}

  find(item: Pick<ReviewItem, "inputHash" | "questionHash" | "question">): Evaluation | undefined {
    const path = this.path(item.inputHash, item.questionHash);
    const pending = this.recovered.get(path);
    if (!existsSync(path) && !pending) return undefined;
    try {
      const value = parseEvaluation(existsSync(path) ? readJson(path) : pending, item.question.criteria);
      if (value.inputHash !== item.inputHash || value.questionHash !== item.questionHash)
        throw new Error("fingerprint");
      return value;
    } catch {
      throw new Exit(`Invalid evaluation cache: ${path}`, "Restore or remove the damaged entry before continuing");
    }
  }

  save(evaluation: Evaluation): void {
    writeJson(this.path(evaluation.inputHash, evaluation.questionHash), evaluation);
  }

  saveBatch(evaluations: Evaluation[]): void {
    if (!evaluations.length) return;
    const path = join(this.directory, "pending", `${crypto.randomUUID()}.json`);
    writeJson(path, evaluations);
    for (const evaluation of evaluations) this.save(evaluation);
    unlinkSync(path);
  }

  recover(): void {
    this.recovered.clear();
    for (const { evaluations } of this.journals()) {
      for (const evaluation of evaluations)
        this.recovered.set(this.path(evaluation.inputHash, evaluation.questionHash), evaluation);
    }
  }

  private *journals(): Generator<{ path: string; evaluations: Evaluation[] }> {
    const directory = join(this.directory, "pending");
    if (!existsSync(directory)) return;
    for (const name of readdirSync(directory)
      .filter((name) => name.endsWith(".json"))
      .sort()) {
      const path = join(directory, name);
      let source: string;
      try {
        source = readFileSync(path, "utf8");
      } catch (error) {
        if (errorCode(error) === "ENOENT") continue;
        throw new Exit(`Cannot read evaluation journal: ${path}`, "Check permissions on the cache directory", 1, {
          cause: error,
        });
      }
      let evaluations: Evaluation[];
      try {
        evaluations = array((value) => parseEvaluation(value))(JSON.parse(source));
        for (const evaluation of evaluations) this.path(evaluation.inputHash, evaluation.questionHash);
      } catch {
        throw new Exit(`Invalid evaluation journal: ${path}`, "Restore or remove the damaged entry before continuing");
      }
      yield { path, evaluations };
    }
  }

  private restorePending(): void {
    for (const { path, evaluations } of this.journals()) {
      for (const evaluation of evaluations) {
        if (!existsSync(this.path(evaluation.inputHash, evaluation.questionHash))) this.save(evaluation);
      }
      unlinkSync(path);
    }
    this.recovered.clear();
  }

  lock(): () => void {
    mkdirSync(this.directory, { recursive: true, mode: DIRECTORY_MODE });
    const path = join(this.directory, "run.lock");
    const owner = JSON.stringify({
      pid: process.pid,
      host: hostname(),
      started: new Date().toISOString(),
      token: crypto.randomUUID(),
    });
    const onSignal = (signal: NodeJS.Signals) => {
      release();
      process.kill(process.pid, signal);
    };
    const release = () => {
      for (const signal of RELEASE_SIGNALS) process.off(signal, onSignal);
      if (holdsLock(path, owner)) unlinkSync(path);
    };
    for (const signal of RELEASE_SIGNALS) process.once(signal, onSignal);
    try {
      if (!createLock(path, owner) && !replaceStaleLock(path, owner))
        throw new Exit(`Argus cache is locked: ${path}`, LOCKED_HINT);
      this.restorePending();
    } catch (error) {
      release();
      throw error;
    }
    return release;
  }

  private path(input: string, question: string): string {
    if (!HASH_PATTERN.test(input) || !HASH_PATTERN.test(question)) throw new Exit("Invalid cache fingerprint");
    return join(this.directory, "evaluations", input, `${question}.json`);
  }
}

export function parseEvaluation(value: unknown, criteria?: Record<string, string>): Evaluation {
  return object<Evaluation>({
    version: (v) => {
      if (v !== CACHE_VERSION) throw new Error("version");
      return v;
    },
    inputHash: textValue,
    questionHash: textValue,
    targetId: textValue,
    questionId: textValue,
    answer: (v) => parseAnswer(v, criteria),
    model: textValue,
    evaluatedAt: textValue,
    requestId: textValue,
  })(value);
}
