import { existsSync } from "node:fs";
import { type ConfigManager, Exit } from "@r5n/cli-core";
import { parsePool } from "../../config/pool-schema";
import type { PoolConfig } from "../../config/pools";
import { githubConnection, resolveApiUrl } from "../../github";
import { createScaleSetClient, type ScaleSetClient } from "../../github/scaleset";
import { homeOf } from "../../home";
import {
  defaultHostId,
  ensurePoolScaleSet,
  isHostId,
  MAX_HOST_ID_LENGTH,
  readScaleSetRecords,
  ScaleSetLabelsError,
  type ScaleSetRecord,
  scaleSetName,
  writeScaleSetRecords,
} from "../../pools/scale-sets";
import { awaitsDestroy, isTerminal, ledgerPath, openLedger } from "../../supervisor";
import type { HydraConfig } from "../../types";

export const SCALE_SET_HINT =
  "Check the GitHub credentials: scale sets need the Self-hosted runners organisation permission (read and write)";

const LABELS_HINT = "Delete that scale set first, or give this host another id with --host";

export function scaleSetClient(config: ConfigManager<HydraConfig>, url: string): ScaleSetClient {
  return createScaleSetClient({ apiUrl: resolveApiUrl(process.env), github: githubConnection(config).client, url });
}

export function validPool(name: string, value: unknown, help: string): PoolConfig {
  try {
    return parsePool(name, value);
  } catch (error) {
    throw new Exit((error as Error).message, help);
  }
}

export function hostIdFrom(option: string | undefined): string {
  const host = option ?? defaultHostId();
  if (host !== undefined && isHostId(host)) return host;
  throw new Exit(
    `The host id "${host ?? ""}" is not lowercase letters and digits, at most ${MAX_HOST_ID_LENGTH} characters`,
    "Name this host with --host, for example --host build1",
  );
}

export async function createScaleSet(
  config: ConfigManager<HydraConfig>,
  fleet: string,
  name: string,
  pool: PoolConfig,
  host: string,
): Promise<string> {
  const home = homeOf(config);
  const records = readScaleSetRecords(home);
  const known = records[name];
  if (known) return `Pool ${name} keeps scale set ${known.name} (id ${known.id})`;
  let record: ScaleSetRecord;
  let adopted: boolean;
  try {
    ({ adopted, record } = await ensurePoolScaleSet(
      scaleSetClient(config, pool.url),
      pool,
      scaleSetName(fleet, name, host),
    ));
  } catch (error) {
    throw new Exit((error as Error).message, error instanceof ScaleSetLabelsError ? LABELS_HINT : SCALE_SET_HINT);
  }
  writeScaleSetRecords(home, { ...records, [name]: record });
  return `${adopted ? "Adopted" : "Created"} scale set ${record.name} (id ${record.id}) in runner group ${record.runnerGroupId}`;
}

export function unfinishedSlotCount(config: ConfigManager<HydraConfig>, pool: string): number {
  const home = homeOf(config);
  if (!existsSync(ledgerPath(home))) return 0;
  return openLedger(home)
    .slots()
    .filter((slot) => slot.pool === pool && (!isTerminal(slot.phase) || awaitsDestroy(slot))).length;
}
