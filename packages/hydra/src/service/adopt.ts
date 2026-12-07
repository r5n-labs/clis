import type { ConfigManager } from "@r5n/cli-core";
import { createProvider } from "../providers";
import { setDesiredState } from "../runner-records";
import type { HydraConfig } from "../types";

export type Adopted = { id: string; profile: string };

export async function adoptRunning(config: ConfigManager<HydraConfig>): Promise<Adopted[]> {
  const entries = config.get("runners") ?? [];
  const adopted: Adopted[] = [];

  for (const [profileName, profile] of Object.entries(config.get("profiles"))) {
    if (profile.provider !== "github") continue;
    const undecided = new Set(
      entries.filter((entry) => entry.profile === profileName && entry.desired === undefined).map((entry) => entry.id),
    );
    const running = (await createProvider(profile, config).list())
      .filter((runner) => runner.status === "running" && undecided.has(runner.id))
      .map((runner) => runner.id);
    await setDesiredState(config, profileName, running, "running");
    adopted.push(...running.map((id) => ({ id, profile: profileName })));
  }
  return adopted;
}
