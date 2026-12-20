import {
  closeSync,
  constants,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { hostname } from "node:os";
import { dirname, join } from "node:path";
import { Exit, hasErrorCode, writeFileAtomically } from "@r5n/cli-core";
import { array, object } from "banditypes";
import { readJson } from "../config/loader";
import { record, textValue } from "../config/validation";
import { CACHE_VERSION, JSON_INDENT } from "../constants";
import type { Evaluation } from "../domain/evaluation";
import type { ReviewItem } from "../domain/review-plan";
import { parseAnswer } from "../providers/systemone/schemas";
import { writeCompactJson } from "./compact-json";

export const LOCK_FILE = "run.lock";
export const PENDING_DIRECTORY = "pending";
export const EVALUATIONS_DIRECTORY = "evaluations";

const RECLAIM_SUFFIX = ".reclaim";
const MAX_RECLAIM_DEPTH = 2;
const FILE_START = 0;
const PADDING_BYTE = 0x20;
const HASH_PATTERN = /^[a-f0-9]{64}$/;
const PRIVATE_MODE = 0o600;
const DIRECTORY_MODE = 0o700;
const RELEASE_SIGNALS = ["SIGINT", "SIGTERM"] as const;
const REPLACE_FAILED_TAG = "CacheLockReplaceFailed";
const LOCKED_HINT = "If a previous run was terminated, verify it is no longer running before removing run.lock";
const RECLAIMING_HINT =
  "Another Argus process is replacing a stale run.lock; retry, or remove the run.lock.reclaim files if no Argus process is running";

function processExists(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return !hasErrorCode(error, "ESRCH");
  }
}

function reclaimFile(lockPath: string): string {
  return `${lockPath}${RECLAIM_SUFFIX}`;
}

function staleContent(content: string): boolean {
  try {
    const owner = record(JSON.parse(content), "cache lock");
    return owner.host === hostname() && Number.isSafeInteger(owner.pid) && !processExists(Number(owner.pid));
  } catch {
    return false;
  }
}

export function isStaleLock(path: string): boolean {
  try {
    return staleContent(readFileSync(path, "utf8"));
  } catch {
    return false;
  }
}

function createLock(path: string, owner: string): boolean {
  try {
    writeFileSync(path, owner, { flag: "wx", mode: PRIVATE_MODE });
    return true;
  } catch (error) {
    if (hasErrorCode(error, "EEXIST")) return false;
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
    return readFileSync(path, "utf8").trimEnd() === owner;
  } catch (error) {
    if (hasErrorCode(error, "ENOENT")) return false;
    throw error;
  }
}

function releaseOwned(path: string, owner: string): void {
  if (!holdsLock(path, owner)) return;
  try {
    unlinkSync(path);
  } catch (error) {
    if (!hasErrorCode(error, "ENOENT")) throw error;
  }
}

function openForTakeOver(path: string): number | undefined {
  try {
    return openSync(path, constants.O_RDWR);
  } catch (error) {
    if (hasErrorCode(error, "ENOENT")) return undefined;
    throw new Exit(
      `Cannot replace the stale Argus lock file: ${path}`,
      "Check its permissions, or remove it once no Argus process is running",
      1,
      { tag: REPLACE_FAILED_TAG, cause: error },
    );
  }
}

function overwriteStale(descriptor: number, owner: string): boolean {
  const current = readFileSync(descriptor);
  if (!staleContent(current.toString("utf8"))) return false;
  const next = Buffer.from(owner);
  const padding = Buffer.alloc(Math.max(0, current.length - next.length), PADDING_BYTE);
  const replacement = Buffer.concat([next, padding]);
  writeSync(descriptor, replacement, 0, replacement.length, FILE_START);
  return true;
}

function takeOver(path: string, owner: string): boolean {
  const descriptor = openForTakeOver(path);
  if (descriptor === undefined) return createLock(path, owner);
  let replaced: boolean;
  try {
    replaced = overwriteStale(descriptor, owner);
  } finally {
    closeSync(descriptor);
  }
  return replaced && (holdsLock(path, owner) || createLock(path, owner));
}

type Claim = "held" | "kept" | "blocked";

const REFUSAL_HINTS: Record<Exclude<Claim, "held">, string> = { kept: LOCKED_HINT, blocked: RECLAIMING_HINT };

function replaceable(path: string, depth: number): boolean {
  if (!existsSync(path)) return true;
  return depth < MAX_RECLAIM_DEPTH && isStaleLock(path) && replaceable(reclaimFile(path), depth + 1);
}

export function isReplaceableLock(path: string): boolean {
  return replaceable(path, 0);
}

function claim(path: string, owner: string, depth: number): Claim {
  if (createLock(path, owner)) return "held";
  if (depth >= MAX_RECLAIM_DEPTH || !isStaleLock(path)) return "kept";
  const guard = reclaimFile(path);
  if (claim(guard, owner, depth + 1) !== "held") return "blocked";
  try {
    if (!takeOver(path, owner)) return "kept";
    console.error(
      `Removed stale Argus ${depth === 0 ? "cache lock" : "reclaim file"} left by a terminated process: ${path}`,
    );
    return "held";
  } finally {
    releaseOwned(guard, owner);
  }
}

type JsonLayout = "pretty" | "compact";

export function writeJson(path: string, value: unknown, layout: JsonLayout = "pretty"): void {
  mkdirSync(dirname(path), { recursive: true, mode: DIRECTORY_MODE });
  const content =
    layout === "compact"
      ? (descriptor: number) => writeCompactJson(descriptor, value)
      : `${JSON.stringify(value, null, JSON_INDENT)}\n`;
  writeFileAtomically(path, content, { mode: PRIVATE_MODE });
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
    const path = join(this.directory, PENDING_DIRECTORY, `${crypto.randomUUID()}.json`);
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
    const directory = join(this.directory, PENDING_DIRECTORY);
    if (!existsSync(directory)) return;
    for (const name of readdirSync(directory)
      .filter((name) => name.endsWith(".json"))
      .sort()) {
      const path = join(directory, name);
      let source: string;
      try {
        source = readFileSync(path, "utf8");
      } catch (error) {
        if (hasErrorCode(error, "ENOENT")) continue;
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
    const path = join(this.directory, LOCK_FILE);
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
      releaseOwned(path, owner);
    };
    for (const signal of RELEASE_SIGNALS) process.once(signal, onSignal);
    try {
      const outcome = claim(path, owner, 0);
      if (outcome !== "held") throw new Exit(`Argus cache is locked: ${path}`, REFUSAL_HINTS[outcome]);
      this.restorePending();
    } catch (error) {
      release();
      throw error;
    }
    return release;
  }

  private path(input: string, question: string): string {
    if (!HASH_PATTERN.test(input) || !HASH_PATTERN.test(question)) throw new Exit("Invalid cache fingerprint");
    return join(this.directory, EVALUATIONS_DIRECTORY, input, `${question}.json`);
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
