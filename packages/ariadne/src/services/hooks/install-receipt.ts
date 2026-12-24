import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { withFileLock } from "@r5n/cli-core";
import { nullable, object, record, string } from "banditypes";
import { readState, writeAtomically } from "./settings-file";

export type InstallReceipt = { original: string | null; installed: string };
export type ReceiptStore =
  | { state: "absent" }
  | { state: "unreadable"; path: string }
  | { state: "readable"; path: string; receipts: Record<string, InstallReceipt> };

const PRIVATE_MODE = 0o600;
const receiptsSchema = record(object({ installed: string(), original: string().or(nullable()) }));

export function inspectReceipts(state: string, store: string): ReceiptStore {
  const path = join(state, store);
  if (!existsSync(path)) return { state: "absent" };
  try {
    return { path, receipts: receiptsSchema(JSON.parse(readFileSync(path, "utf8"))), state: "readable" };
  } catch {
    return { path, state: "unreadable" };
  }
}

export function readReceipt(state: string, file: string, store: string): InstallReceipt | null {
  return readReceipts(state, store)[file] ?? null;
}

export function writeReceipt(state: string, file: string, receipt: InstallReceipt | null, store: string): void {
  if (receipt === null && readReceipts(state, store)[file] === undefined) return;
  const path = join(state, store);
  mkdirSync(state, { recursive: true });
  withFileLock(path, () => {
    const { [file]: previous, ...others } = readReceipts(state, store);
    if (receipt === null && previous === undefined) return;
    const receipts = receipt === null ? others : { ...others, [file]: receipt };
    writeAtomically(path, `${JSON.stringify(receipts)}\n`, PRIVATE_MODE);
  });
}

function readReceipts(state: string, store: string): Record<string, InstallReceipt> {
  return readState(join(state, store), receiptsSchema, {});
}
