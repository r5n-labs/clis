import { accountHome } from "./account-home";
import { type TouchIdProvider, touchIdProvider } from "./touch-id";

export type PresenceProviders = { accountHome: () => string | null; touchId: TouchIdProvider };

export const PRESENCE_PROVIDERS: PresenceProviders = { accountHome, touchId: touchIdProvider };
