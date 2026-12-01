import { realpathSync, rmSync } from "node:fs";
import { join } from "node:path";
import { readReceipt, writeReceipt } from "../hooks/install-receipt";
import { type InstallAction, settingsText, writeSettings } from "../hooks/settings-file";

export type ManagedFile = {
  base: string;
  file: string;
  receipts: { directory: string; store: string };
  managed(text: string | null): boolean;
  install(text: string | null): string;
  remove(text: string): string | null;
};

export function installManagedFile(target: ManagedFile): InstallAction {
  const { base, file, receipts } = target;
  const before = settingsText(base, file);
  const next = target.install(before);
  const receipt = readReceipt(receipts.directory, file, receipts.store);
  const fresh = target.managed(before) ? undefined : before;
  const original = receipt?.installed === before ? receipt.original : fresh;
  const action = writeSettings(base, file, next);
  const installed = settingsText(base, file) ?? "";
  writeReceipt(receipts.directory, file, original === undefined ? null : { installed, original }, receipts.store);
  return action;
}

export function uninstallManagedFile(target: ManagedFile): InstallAction {
  const { base, file, receipts } = target;
  const before = settingsText(base, file);
  if (before === null || !target.managed(before)) return "unchanged";
  const receipt = readReceipt(receipts.directory, file, receipts.store);
  const restored = receipt?.installed === before ? receipt.original : target.remove(before);
  writeReceipt(receipts.directory, file, null, receipts.store);
  if (restored !== null) return writeSettings(base, file, restored);
  rmSync(realpathSync(join(base, file)));
  return "removed";
}

export function managedState(target: Pick<ManagedFile, "base" | "file" | "managed">): boolean {
  return target.managed(settingsText(target.base, target.file));
}
