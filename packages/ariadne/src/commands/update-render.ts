import type { NotifySetting } from "../services/update/enabled";
import type { InstallMethod } from "../services/update/installer";

export type UserInstallStep = "planned" | "ran" | "absent";

export type UpdateDocument = {
  current: string;
  latest: string | null;
  updateAvailable: boolean;
  checkedAt: string | null;
  method: InstallMethod | null;
  command: string | null;
  reason: string | null;
  notify: NotifySetting;
  applied: boolean;
  userInstall: UserInstallStep | null;
};

export type NotifyDocument = { notify: NotifySetting };

const USER_INSTALL_TEXT: Readonly<Record<UserInstallStep, string>> = {
  absent: "No user-scope install of ari exists, so there is nothing more to update.",
  planned: "Then the new ari runs its user-scope install, which shows its changes and asks before it writes.",
  ran: "The new ari ran its user-scope install.",
};

export function renderUpdate(document: UpdateDocument): string {
  return [statusLine(document), ...actionLines(document), ...notifyLines(document)].join("\n");
}

export function renderNotify({ notify }: NotifyDocument): string {
  return notify === "on"
    ? "Update notices are on: ari checks for a newer release at most once a day."
    : "Update notices are off: ari checks for a newer release only when you run 'ari update'.";
}

function statusLine({ current, latest, reason, updateAvailable }: UpdateDocument): string {
  if (latest === null) return `Ariadne ${current}; the newest release is unknown: ${reason ?? "no answer"}.`;
  return updateAvailable
    ? `Ariadne ${latest} is available (this is ${current}).`
    : `Ariadne ${current} is up to date (the newest release is ${latest}).`;
}

function actionLines({ applied, command, method, updateAvailable, userInstall, latest }: UpdateDocument): string[] {
  const steps = userInstall === null ? [] : [USER_INSTALL_TEXT[userInstall]];
  if (applied) return [`Updated with: ${command ?? ""}`, ...steps];
  if (userInstall !== null) return [`Would run: ${command ?? ""}`, ...steps];
  if (!updateAvailable && latest !== null) return [];
  if (method === null) return ["This ari was not installed by a package manager that ari knows; update it by hand."];
  return [`Update with: ari update --apply (runs '${command ?? ""}')`];
}

function notifyLines({ notify }: UpdateDocument): string[] {
  return notify === "off" ? ["Update notices are off; 'ari update --notify on' turns them on."] : [];
}
