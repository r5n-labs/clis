import { lstatSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { writeFileAtomically } from "@r5n/cli-core";
import {
  readEnum,
  readNonEmptyString,
  readNullableString,
  readObject,
  readRequired,
  ValidationError,
} from "../../domain/validate";
import { insideRun } from "../run-marker";
import { homeDirectory, sameDirectory } from "./account-home";
import { type HomeFileRead, isMissing, readHomeFile, USER_STATE, userStateDirectory } from "./home-file";
import { PRESENCE_PROVIDERS } from "./providers";
import { STORED_PRESENCE_METHODS, type StoredPresenceMethod } from "./types";

export type HomeMatch = { status: "same" } | { status: "unknown" } | { status: "other"; account: string };
export type AgentPermission = { v: 1; method: StoredPresenceMethod; publicKey: string | null; setAt: string };

export const PERMISSION_COMMAND = "ari install --presence";
export const PERMISSION_UNDO = "ari uninstall --presence";

const PERMISSION_VERSION = 1;
const PERMISSION_FILE = "agent-approvals.json";
const PERMISSION_NAME = "permission for agents";
const PERMISSION_KEYS = ["v", "method", "publicKey", "setAt"] as const;
const DIRECTORY_MODE = 0o700;
const FILE_MODE = 0o600;

export function agentPermissionPath(): string {
  return join(userStateDirectory(), PERMISSION_FILE);
}

export function readAgentPermission(): HomeFileRead<AgentPermission> {
  return readHomeFile(agentPermissionPath(), PERMISSION_NAME, parseAgentPermission);
}

export function agentsMayStart(): boolean {
  return readAgentPermission().status === "valid";
}

export function agentsMayOpenDialog(): boolean {
  return !insideRun() && agentsMayStart();
}

export function accountHomeMatch(): HomeMatch {
  const account = PRESENCE_PROVIDERS.accountHome();
  if (account === null) return { status: "unknown" };
  return sameDirectory(account, homeDirectory()) ? { status: "same" } : { account, status: "other" };
}

export function hiddenPermission(): string | null {
  const match = accountHomeMatch();
  if (match.status !== "other") return null;
  const path = join(match.account, USER_STATE, PERMISSION_FILE);
  return isAbsent(path) ? null : path;
}

export function writeAgentPermission(method: StoredPresenceMethod, publicKey: string | null): AgentPermission {
  const permission: AgentPermission = { method, publicKey, setAt: new Date().toISOString(), v: PERMISSION_VERSION };
  const path = agentPermissionPath();
  mkdirSync(dirname(path), { mode: DIRECTORY_MODE, recursive: true });
  writeFileAtomically(path, `${JSON.stringify(permission)}\n`, { durable: true, mode: FILE_MODE });
  return permission;
}

export function removeAgentPermission(): boolean {
  const present = readAgentPermission().status !== "absent";
  rmSync(agentPermissionPath(), { force: true });
  return present;
}

function isAbsent(path: string): boolean {
  try {
    lstatSync(path);
    return false;
  } catch (error) {
    return isMissing(error);
  }
}

export function parseAgentPermission(value: unknown): AgentPermission {
  const record = readObject(value, "permission", PERMISSION_KEYS);
  if (record.v !== PERMISSION_VERSION) throw new ValidationError(`permission.v must be ${PERMISSION_VERSION}`);
  const method = readRequired(record.method, "permission.method", (item, path) =>
    readEnum(STORED_PRESENCE_METHODS, item, path),
  );
  const publicKey = readNullableString(record.publicKey ?? null, "permission.publicKey");
  if ((method === "key") !== (publicKey !== null)) {
    throw new ValidationError("permission.publicKey belongs to the method key, and only to it");
  }
  return {
    method,
    publicKey,
    setAt: readRequired(record.setAt, "permission.setAt", readNonEmptyString),
    v: PERMISSION_VERSION,
  };
}
