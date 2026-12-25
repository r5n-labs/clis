import { type TouchIdProvider, touchIdProvider } from "./touch-id";

export type PresenceProviders = { touchId: TouchIdProvider };

export const PRESENCE_PROVIDERS: PresenceProviders = { touchId: touchIdProvider };
