import { type InstallAction, plannedAction } from "../hooks/settings-file";
import type { FileView } from "./file-view";

export type Removal = { kind: "none" } | { kind: "delete" } | { kind: "write"; text: string; exact: boolean };
export type RestoredFrom = "original" | "entries";
export type Removed = { action: InstallAction; restored: RestoredFrom | null };

export const NO_REMOVAL: Removal = { kind: "none" };
export const DELETE_FILE: Removal = { kind: "delete" };

export function rewriteTo(text: string, exact: boolean): Removal {
  return { exact, kind: "write", text };
}

export function carryOut(base: string, file: string, removal: Removal, view: FileView): Removed {
  switch (removal.kind) {
    case "none":
      return { action: "unchanged", restored: null };
    case "delete":
      view.remove(base, file);
      return { action: "removed", restored: null };
    case "write": {
      const action = plannedAction(view.read(base, file), removal.text);
      if (action !== "unchanged") view.write(base, file, removal.text);
      return { action, restored: removal.exact ? "original" : "entries" };
    }
  }
}
