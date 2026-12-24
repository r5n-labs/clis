import { rmSync } from "node:fs";
import { join } from "node:path";
import { array, enums, number, object, string } from "banditypes";
import { readState, writeAtomically } from "../hooks/settings-file";
import { USER_AGENTS, type UserAgent } from "../hooks/user-hooks";
import { type UserEnvironment, userState } from "../integrations/user-paths";
import { USER_SKILLS, type UserSkill } from "./user-skill";

export type UserManifest = {
  schema: number;
  ariVersion: string;
  agents: UserAgent[];
  skills: UserSkill[];
  installedAt: string;
};
export type ManifestAction = "created" | "updated" | "unchanged";

export const USER_MANIFEST_SCHEMA = 1;

const MANIFEST_FILE = "user-install.json";
const PRIVATE_MODE = 0o600;
const JSON_INDENT = 2;

const manifestSchema = object({
  agents: array(enums(USER_AGENTS)),
  ariVersion: string(),
  installedAt: string(),
  schema: number(),
  skills: array(enums(USER_SKILLS)),
});

export function userManifestPath(env: UserEnvironment = process.env): string {
  return join(userState(env), MANIFEST_FILE);
}

export function userManifestOf(value: unknown): UserManifest {
  return manifestSchema(value);
}

export function readUserManifest(env: UserEnvironment = process.env): UserManifest | null {
  return readState(userManifestPath(env), (value) => manifestSchema(value), null);
}

export function manifestAction(
  current: Omit<UserManifest, "installedAt">,
  env: UserEnvironment = process.env,
): ManifestAction {
  const previous = readUserManifest(env);
  if (previous === null) return "created";
  return sameManifest(previous, current) ? "unchanged" : "updated";
}

export function writeUserManifest(
  current: Omit<UserManifest, "installedAt">,
  now: Date,
  env: UserEnvironment = process.env,
): ManifestAction {
  const action = manifestAction(current, env);
  if (action === "unchanged") return action;
  rewriteUserManifest({ ...current, installedAt: now.toISOString() }, env);
  return action;
}

export function rewriteUserManifest(manifest: UserManifest, env: UserEnvironment = process.env): void {
  writeAtomically(userManifestPath(env), `${JSON.stringify(manifest, null, JSON_INDENT)}\n`, PRIVATE_MODE);
}

export function removeUserManifest(env: UserEnvironment = process.env): void {
  rmSync(userManifestPath(env), { force: true });
}

function sameManifest(previous: UserManifest, current: Omit<UserManifest, "installedAt">): boolean {
  return (
    previous.schema === current.schema &&
    previous.ariVersion === current.ariVersion &&
    previous.agents.join(",") === current.agents.join(",") &&
    previous.skills.join(",") === current.skills.join(",")
  );
}
