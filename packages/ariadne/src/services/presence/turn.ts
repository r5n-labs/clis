import { join } from "node:path";
import { Exit, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { withLockNow } from "../record-lock";
import { userStateDirectory } from "./preference";
import { NOTHING_RECORDED, type PresenceMethod, presenceUnavailable } from "./types";

const LOCK_FILE = "confirm.lock";

export function touchLockPath(): string {
  return join(userStateDirectory(), LOCK_FILE);
}

export async function oneTouchAtATime<T>(
  method: PresenceMethod,
  use: () => Promise<T>,
  kept: string = NOTHING_RECORDED,
): Promise<T> {
  if (method === "terminal") return use();
  const path = touchLockPath();
  return withLockNow(path, use, {
    held: () => presenceBusy(path, kept),
    unusable: (cause) => presenceUnavailable(method, `the lock ${path} cannot be taken: ${cause}`, kept),
  });
}

function presenceBusy(path: string, kept: string): Exit {
  return new Exit(
    `Another ari process waits for a touch or for Touch ID, and one touch must not answer two requests, so ${kept}`,
    `Finish or cancel the other request, then run the command again; if no ari process is running, delete ${path}`,
    FAILURE_EXIT_CODE,
    { tag: "PresenceBusy" },
  );
}
