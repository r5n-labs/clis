import { join } from "node:path";
import { nullable, object, record, string } from "banditypes";
import { readState, writeAtomically } from "./settings-file";

export type InstallReceipt = { original: string | null; installed: string };

const RECEIPTS_FILE = "hooks.json";
const PRIVATE_MODE = 0o600;
const receiptsSchema = record(object({ installed: string(), original: string().or(nullable()) }));

export function readReceipt(state: string, file: string, store = RECEIPTS_FILE): InstallReceipt | null {
  return readReceipts(state, store)[file] ?? null;
}

export function writeReceipt(state: string, file: string, receipt: InstallReceipt | null, store = RECEIPTS_FILE): void {
  const { [file]: previous, ...others } = readReceipts(state, store);
  if (receipt === null && previous === undefined) return;
  const receipts = receipt === null ? others : { ...others, [file]: receipt };
  writeAtomically(join(state, store), `${JSON.stringify(receipts)}\n`, PRIVATE_MODE);
}

function readReceipts(state: string, store: string): Record<string, InstallReceipt> {
  return readState(join(state, store), receiptsSchema, {});
}
