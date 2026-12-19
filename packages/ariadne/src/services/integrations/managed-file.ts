import { type InstallReceipt, readReceipt, writeReceipt } from "../hooks/install-receipt";
import { type InstallAction, settingsText, writeSettings } from "../hooks/settings-file";
import type { FileView } from "./file-view";
import { carryOut, DELETE_FILE, NO_REMOVAL, type Removal, type Removed, rewriteTo } from "./removal";

export type RemovableFile = {
  base: string;
  file: string;
  receipts: { directory: string; store: string };
  managed(text: string | null): boolean;
  remove(text: string): string | null;
};

export type ManagedFile = RemovableFile & { install(text: string | null): string };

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

function managedRemoval(target: RemovableFile, before: string | null, receipt: InstallReceipt | null): Removal {
  if (before === null || !target.managed(before)) return NO_REMOVAL;
  if (receipt?.installed !== before) {
    const remaining = target.remove(before);
    return remaining === null ? DELETE_FILE : rewriteTo(remaining, false);
  }
  return receipt.original === null ? DELETE_FILE : rewriteTo(receipt.original, true);
}

export function removeManagedFile(target: RemovableFile, view: FileView, forget: boolean): Removed {
  const { base, file, receipts } = target;
  const receipt = readReceipt(receipts.directory, file, receipts.store);
  const removed = carryOut(base, file, managedRemoval(target, view.read(base, file), receipt), view);
  if (forget) writeReceipt(receipts.directory, file, null, receipts.store);
  return removed;
}

export function removeManagedLink(target: RemovableFile, held: boolean, view: FileView, forget: boolean): Removed {
  const { base, file, receipts } = target;
  const removed = carryOut(base, file, held ? DELETE_FILE : NO_REMOVAL, view);
  if (forget) writeReceipt(receipts.directory, file, null, receipts.store);
  return removed;
}

export function forgetManagedFile({ file, receipts }: Pick<RemovableFile, "file" | "receipts">): void {
  writeReceipt(receipts.directory, file, null, receipts.store);
}

export function managedState(target: Pick<RemovableFile, "base" | "file" | "managed">): boolean {
  return target.managed(settingsText(target.base, target.file));
}
