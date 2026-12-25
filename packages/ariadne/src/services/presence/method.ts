import { presenceKey } from "./challenge";
import { type PresencePreference, readPresencePreference } from "./preference";
import { PRESENCE_PROVIDERS } from "./providers";
import { hasTerminals } from "./terminal";
import { needsTerminal, type PresenceChoice, presenceUnavailable } from "./types";

export async function resolvePresence(root: string): Promise<PresenceChoice> {
  const read = readPresencePreference();
  switch (read.status) {
    case "valid":
      return preferredPresence(root, read.preference);
    case "invalid":
      throw presenceUnavailable(null, read.reason);
    case "absent":
      return firstPresence(root);
  }
}

async function preferredPresence(root: string, preference: PresencePreference): Promise<PresenceChoice> {
  switch (preference.method) {
    case "key": {
      const key = await presenceKey(root);
      if (key.setup === null) throw presenceUnavailable("key", key.reason);
      const { publicKey, requireVerified } = preference;
      if (publicKey !== null && publicKey !== key.setup.publicKey) {
        throw presenceUnavailable("key", `the signing key ${key.setup.fingerprint} is not the key that was set up`);
      }
      return { method: "key", requireVerified, setup: key.setup };
    }
    case "touch-id": {
      const ready = await PRESENCE_PROVIDERS.touchId.available();
      if (!ready.available) throw presenceUnavailable("touch-id", ready.detail);
      return { method: "touch-id" };
    }
  }
}

async function firstPresence(root: string): Promise<PresenceChoice> {
  const key = await presenceKey(root);
  if (key.setup !== null) return { method: "key", requireVerified: false, setup: key.setup };
  const ready = await PRESENCE_PROVIDERS.touchId.available();
  if (ready.available) return { method: "touch-id" };
  if (!hasTerminals()) throw needsTerminal();
  return { method: "terminal" };
}
