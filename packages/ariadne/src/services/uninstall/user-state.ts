import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { ConfigManager } from "@r5n/cli-core";
import { NOTICES_FILE } from "../hooks/notice";
import { SEEN_FILE } from "../hooks/user-scope";
import { userState } from "../integrations/user-paths";
import { CACHE_FILE, LOCK_FILE } from "../update/cache";
import { NOTIFY_KEY, type NotifySetting, STATE_FILE } from "../update/enabled";

type NotifyState = { [NOTIFY_KEY]?: NotifySetting };

export type UserStateParts = { files: string[]; notifyKey: boolean };

const STATE_FILES = [CACHE_FILE, LOCK_FILE, NOTICES_FILE, SEEN_FILE];
const DISPLAY_DIRECTORY = "~/.ari";
const DETAIL_LEAD = "with the user state: ";
const LIST_SEPARATOR = ", ";

export function userStateParts(): UserStateParts {
  const base = userState();
  return {
    files: STATE_FILES.filter((file) => existsSync(join(base, file))),
    notifyKey: notifyStateOf(join(base, STATE_FILE))?.get(NOTIFY_KEY) !== undefined,
  };
}

export function userStateDetail({ files, notifyKey }: UserStateParts): string | null {
  const parts = [
    ...files.map((file) => `${DISPLAY_DIRECTORY}/${file}`),
    ...(notifyKey ? [`the ${NOTIFY_KEY} key of ${DISPLAY_DIRECTORY}/${STATE_FILE}`] : []),
  ];
  return parts.length === 0 ? null : `${DETAIL_LEAD}${parts.join(LIST_SEPARATOR)}`;
}

export function clearUserState({ files, notifyKey }: UserStateParts): void {
  const base = userState();
  for (const file of files) rmSync(join(base, file), { force: true });
  if (!notifyKey) return;
  const path = join(base, STATE_FILE);
  const state = notifyStateOf(path);
  if (state === null || state.get(NOTIFY_KEY) === undefined) return;
  state.delete(NOTIFY_KEY);
  if (Object.keys(state.getAll()).length === 0) rmSync(path, { force: true });
}

function notifyStateOf(path: string): ConfigManager<NotifyState> | null {
  if (!existsSync(path)) return null;
  const state = new ConfigManager<NotifyState>(path, {});
  try {
    state.getAll();
    return state;
  } catch {
    return null;
  }
}
