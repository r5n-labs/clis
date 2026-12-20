import { realpathSync, rmSync } from "node:fs";
import { join } from "node:path";
import { settingsText, writeSettings } from "../hooks/settings-file";

export type FileView = {
  read(base: string, file: string): string | null;
  write(base: string, file: string, text: string): void;
  remove(base: string, file: string): void;
};

export const diskView: FileView = {
  read: settingsText,
  remove: (base, file) => {
    rmSync(realpathSync(join(base, file)));
  },
  write: (base, file, text) => {
    writeSettings(base, file, text);
  },
};

export const linkSafeView: FileView = {
  ...diskView,
  remove: (base, file) => {
    rmSync(join(base, file));
  },
};

export function overlayView(): FileView {
  const overlay = new Map<string, string | null>();
  return {
    read: (base, file) => {
      const path = join(base, file);
      return overlay.has(path) ? (overlay.get(path) ?? null) : settingsText(base, file);
    },
    remove: (base, file) => {
      overlay.set(join(base, file), null);
    },
    write: (base, file, text) => {
      overlay.set(join(base, file), text);
    },
  };
}
