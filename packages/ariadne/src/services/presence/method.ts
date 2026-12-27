import { agentVariable } from "../agent-marker";
import { homeDirectory } from "./account-home";
import {
  type AgentPermission,
  agentPermissionPath,
  hiddenPermission,
  PERMISSION_UNDO,
  readAgentPermission,
} from "./agents";
import { presenceKey } from "./challenge";
import { type PresencePreference, presencePreferencePath, readPresencePreference } from "./preference";
import { PRESENCE_PROVIDERS } from "./providers";
import { hasTerminals } from "./terminal";
import { agentTerminal, NOTHING_RECORDED, needsTerminal, type PresenceChoice, presenceUnavailable } from "./types";

const PINNED_HINT = `While agents may start the approval dialog, only the method that was set up with it confirms a decision; a person turns that off with '${PERMISSION_UNDO}'`;
const ONE_KEY_HINT =
  "Keep the key that was set up as user.signingkey in your global git config, and unset another one in that worktree";
const OTHER_HOME_HINT = "Run the command with HOME set to this account's own home directory";

type MethodRule = Pick<PresencePreference, "method" | "publicKey" | "requireVerified">;

export async function resolvePresence(root: string): Promise<PresenceChoice> {
  const hidden = hiddenPermission();
  if (hidden !== null) {
    const cause = `HOME is ${homeDirectory()}, but ${hidden} in this account's home says which method confirms a decision`;
    throw presenceUnavailable(null, cause, NOTHING_RECORDED, OTHER_HOME_HINT);
  }
  const agents = readAgentPermission();
  switch (agents.status) {
    case "valid":
      return pinnedPresence(root, agents.value);
    case "invalid":
      throw presenceUnavailable(null, agents.reason, NOTHING_RECORDED, PINNED_HINT);
    case "absent":
      return ownPresence(root);
  }
}

export async function requirePinnedKeys(presence: PresenceChoice, roots: readonly string[]): Promise<void> {
  if (presence.method !== "key" || presence.pinned === null) return;
  for (const root of new Set(roots)) {
    const key = await presenceKey(root);
    if (key.setup?.publicKey === presence.pinned) continue;
    const cause = key.setup === null ? key.reason : otherKey(key.setup.fingerprint);
    throw presenceUnavailable("key", `${cause} (in ${root})`, NOTHING_RECORDED, ONE_KEY_HINT);
  }
}

function otherKey(fingerprint: string): string {
  return `the signing key ${fingerprint} is not the key that was set up`;
}

async function pinnedPresence(root: string, { method, publicKey }: AgentPermission): Promise<PresenceChoice> {
  const own = readPresencePreference();
  if (own.status === "invalid") throw presenceUnavailable(null, own.reason);
  if (own.status === "valid" && !agrees(own.value, method, publicKey)) {
    const cause = `${presencePreferencePath()} asks for another method than ${agentPermissionPath()}`;
    throw presenceUnavailable(null, cause, NOTHING_RECORDED, PINNED_HINT);
  }
  const requireVerified = own.status === "valid" && own.value.requireVerified;
  return requiredPresence(root, { method, publicKey, requireVerified }, PINNED_HINT);
}

function agrees(own: PresencePreference, method: string, publicKey: string | null): boolean {
  return own.method === method && (own.publicKey === null || own.publicKey === publicKey);
}

async function ownPresence(root: string): Promise<PresenceChoice> {
  const read = readPresencePreference();
  switch (read.status) {
    case "valid":
      return requiredPresence(root, read.value);
    case "invalid":
      throw presenceUnavailable(null, read.reason);
    case "absent":
      return firstPresence(root);
  }
}

async function requiredPresence(root: string, rule: MethodRule, hint?: string): Promise<PresenceChoice> {
  switch (rule.method) {
    case "key": {
      const key = await presenceKey(root);
      if (key.setup === null) throw presenceUnavailable("key", key.reason, NOTHING_RECORDED, hint);
      const { publicKey, requireVerified } = rule;
      if (publicKey !== null && publicKey !== key.setup.publicKey) {
        throw presenceUnavailable("key", otherKey(key.setup.fingerprint), NOTHING_RECORDED, hint);
      }
      return { method: "key", pinned: publicKey, requireVerified, setup: key.setup };
    }
    case "touch-id": {
      const ready = await PRESENCE_PROVIDERS.touchId.available();
      if (!ready.available) throw presenceUnavailable("touch-id", ready.detail, NOTHING_RECORDED, hint);
      return { method: "touch-id" };
    }
  }
}

async function firstPresence(root: string): Promise<PresenceChoice> {
  const key = await presenceKey(root);
  if (key.setup !== null) return { method: "key", pinned: null, requireVerified: false, setup: key.setup };
  const ready = await PRESENCE_PROVIDERS.touchId.available();
  if (ready.available) return { method: "touch-id" };
  if (!hasTerminals()) throw needsTerminal();
  const variable = agentVariable();
  if (variable !== null) throw agentTerminal(variable);
  return { method: "terminal" };
}
