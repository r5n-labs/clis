import { join } from "node:path";
import { nullable, object, record, string } from "banditypes";
import { readState, writeAtomically } from "./settings-file";

export type InstallReceipt = { original: string | null; installed: string };

const RECEIPTS_FILE = "hooks.json";
const PRIVATE_MODE = 0o600;
const receiptsSchema = record(object({ installed: string(), original: string().or(nullable()) }));

export function readReceipt(state: string, file: string): InstallReceipt | null {
  return readReceipts(state)[file] ?? null;
}

export function writeReceipt(state: string, file: string, receipt: InstallReceipt | null): void {
  const { [file]: previous, ...others } = readReceipts(state);
  if (receipt === null && previous === undefined) return;
  const receipts = receipt === null ? others : { ...others, [file]: receipt };
  writeAtomically(join(state, RECEIPTS_FILE), `${JSON.stringify(receipts)}\n`, PRIVATE_MODE);
}

function readReceipts(state: string): Record<string, InstallReceipt> {
  return readState(join(state, RECEIPTS_FILE), receiptsSchema, {});
}
