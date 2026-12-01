import { type ConfigManager, Exit, select } from "@r5n/cli-core";
import { CLI_BIN } from "../../constants";
import type { Stone } from "../../domain";
import { StoneManager } from "../../services";
import type { SisyphusConfig } from "../../types";
import { requireInitialised } from "../config";

export function openStoneManager(config: ConfigManager<SisyphusConfig>): StoneManager {
  requireInitialised(config, CLI_BIN);
  return new StoneManager(config);
}

export async function resolveStone(
  action: string,
  id: string | undefined,
  manager: StoneManager,
  interactive: boolean,
): Promise<Stone> {
  if (interactive) return promptStone(action, manager);

  if (!id) {
    throw new Exit("Stone ID is required", `Usage: ${CLI_BIN} stone ${action} <id>`);
  }

  const stone = await manager.get(id);
  if (!stone) {
    throw new Exit(`Stone '${id}' not found`, `Run '${CLI_BIN} stone list' to see available stones`, 1, {
      tag: "StoneNotFound",
    });
  }

  return stone;
}

async function promptStone(action: string, manager: StoneManager): Promise<Stone> {
  const stones = await manager.list();

  if (stones.length === 0) throw new Exit("No pending stones found");

  const options = stones.map((s) => ({ label: `${s.id} - ${s.message}`, value: s }));
  return select({ message: `Select a stone to ${action}`, options });
}
