import { join } from "node:path";
import { args, Exit, validateKnownArgs } from "@r5n/cli-core";
import { version } from "../../../package.json";
import { createAlertQueue, createSinks, fileAlertStore } from "../../alerts";
import type { Alert } from "../../alerts/types";
import { BaseCommand, type Ctx } from "../../base-command";
import { configuredSinks } from "../../config/alerts";
import type { NetworkPool } from "../../drivers/apple-container";
import { probeHost } from "../../drivers/host";
import { githubConnection, resolveApiUrl } from "../../github";
import { createGuardReader, createGuardWatch, mintedRunners, readGuardRecord } from "../../guard";
import { homeOf } from "../../home";
import { connectHost, DEFAULT_SOCKET_DIR } from "../../host";
import { readScaleSetRecords } from "../../pools/scale-sets";
import { applyPrune, imageRemover, planPrune, SLOT_LOGS_DIR, startServing, stopServing } from "../../prune";
import {
  awaitsDestroy,
  createDiskWatch,
  createHostLink,
  createHostOffers,
  createReconciler,
  HostOffersError,
  isTerminal,
  LedgerFileError,
  openLedger,
  poolRegistrations,
  type SlotLedger,
  type Supervisor,
  slotRequests,
  startSupervisor,
} from "../../supervisor";
import { NO_SINK_HINT } from "../alerts/report";
import { readRecordOrExit } from "../guard/shared";
import { demandSources, planPools, scaleSetClients, slotSpec } from "./pools";

const serveArgs = args({
  socket: {
    description: "Ask the host daemon on this socket for leases",
    displayDefault: `${DEFAULT_SOCKET_DIR}/<fleet id>.sock`,
    type: "string",
  },
});

type ServeCtx = Ctx<typeof serveArgs>;

const STOP_SIGNALS = ["SIGINT", "SIGTERM"] as const;
const DELIVER_EVERY_MS = 30_000;

export class ServeCommand extends BaseCommand {
  name = "serve";
  description = "Run this fleet's pools: start a fresh guest for each job their demand sources bring, until stopped";
  args = serveArgs;

  async execute(ctx: ServeCtx) {
    validateKnownArgs(ctx.args, serveArgs, "Run 'hydra serve --help' for supported options");
    const fleet = ctx.config.get("fleet");
    const pools = ctx.config.get("pools") ?? {};
    if (!fleet || Object.keys(pools).length === 0) {
      throw new Exit("This home has no pools to serve", "Add one with hydra pool add");
    }
    const alerts = ctx.config.get("alerts");
    if (configuredSinks(alerts).length === 0) throw new Exit("Pools need an alert sink", NO_SINK_HINT);
    const home = homeOf(ctx.config);
    if (!readRecordOrExit(home)) {
      throw new Exit(
        "Pools need a guard record",
        "Run hydra guard record once the runner groups and policies are as they should be",
      );
    }
    const ledger = openLedgerOrExit(home);
    const log = (line: string) => process.stdout.write(`${new Date().toISOString()} ${line}\n`);

    const queue = createAlertQueue({
      fleet: fleet.id,
      sinks: createSinks(alerts, { env: process.env, version }),
      store: fileAlertStore(home),
    });
    const deliver = (): void => {
      queue.deliver().catch((error: unknown) => log(`alert delivery failed: ${String(error)}`));
    };
    const alert = (raised: Alert) => {
      queue.raise(raised);
      log(
        `alert ${raised.reason}${raised.pool ? ` for pool ${raised.pool}` : ""}${raised.detail ? `: ${raised.detail}` : ""}`,
      );
      deliver();
    };

    const github = githubConnection(ctx.config).client;
    const guard = createGuardWatch({
      alert,
      log,
      minted: () => mintedRunners(ledger.slots()),
      pools,
      reader: createGuardReader(github),
      record: () => readGuardRecord(home),
    });
    const plan = planPools(fleet, pools, await probeHost(), home);
    let supervisor: Supervisor | undefined;
    const link = createHostLink({
      connect: () => connectHost(ctx.args.socket || join(DEFAULT_SOCKET_DIR, `${fleet.id}.sock`)),
      reported: (reply) => supervisor?.reported(reply),
      slots: () => slotRequests(ledger, pools),
    });
    const apiUrl = resolveApiUrl(process.env);
    const scaleSetClient = scaleSetClients(apiUrl, github);
    const records = readScaleSetRecords(home);
    const sources = demandSources(pools, plan, {
      alert,
      apiUrl,
      capacity: (pool) => (guard.held(pool) === undefined ? offers.capacity(pool) : 0),
      github,
      ledger,
      onDemand: async () => supervisor?.tick(),
      records,
      scaleSetClient,
      serving: (pool) =>
        (supervisor?.status().pools.find((entry) => entry.pool === pool)?.health ?? "serving") === "serving",
    });
    const offers = hostOffersOrExit(() =>
      createHostOffers({
        alert,
        assigned: (pool) => sources[pool]?.status().demand ?? 0,
        offer: (list) => link.offer(list),
        pools: Object.fromEntries(Object.entries(pools).filter(([pool]) => sources[pool] !== undefined)),
        slots: () => ledger.slots(),
      }),
    );

    for (const [pool, detail] of Object.entries(plan.unavailable)) log(`pool ${pool} takes no new jobs: ${detail}`);
    const serving = startServing(home, Object.values(plan.images), guestsLive(ledger));
    if (!serving) log("could not read the images an earlier hydra serve started guests from; every image is kept");
    const disk = createDiskWatch({
      alert,
      log,
      prune: (signal) =>
        applyPrune(planPrune({ fleet: fleet.id, home, now: Date.now(), serving }), imageRemover(), signal),
      read: async () => {
        const status = await link.status();
        return { freeGiB: status.live.diskFreeGiB, state: status.disk };
      },
    });
    await prepareNetworks(plan.networks, log);
    const reconciler = createReconciler({
      alert,
      degrade: (detail) => supervisor?.degrade(detail),
      drivers: plan.drivers,
      fleet: fleet.id,
      github,
      ledger,
      log,
      networks: plan.networks,
      records: () => readScaleSetRecords(home),
      registrations: poolRegistrations(pools, records, { github, scaleSetClient }),
      retire: (slot) => supervisor?.retire(slot),
    });
    await guard.round();
    supervisor = await startSupervisor({
      alert,
      drivers: plan.drivers,
      fleet: fleet.id,
      held: guard.held,
      host: link,
      ledger,
      log,
      logsDir: join(home, SLOT_LOGS_DIR),
      offers,
      pools,
      runnerLeft: reconciler.left,
      sources,
      spec: slotSpec(pools, plan.images),
      unavailable: plan.unavailable,
    });
    reconciler.start();
    guard.start();
    disk.start();
    const delivery = setInterval(deliver, DELIVER_EVERY_MS);
    await stopSignal();
    clearInterval(delivery);
    log("stopping; running guests keep their jobs");
    await reconciler.stop();
    await guard.stop();
    await disk.stop();
    await supervisor.stop();
    stopServing(home, guestsLive(ledger));
    await queue.deliver({ flush: true }).catch(() => undefined);
  }
}

function guestsLive(ledger: SlotLedger): boolean {
  return ledger.slots().some((slot) => !isTerminal(slot.phase) || awaitsDestroy(slot));
}

function openLedgerOrExit(home: string): SlotLedger {
  try {
    return openLedger(home);
  } catch (error) {
    if (error instanceof LedgerFileError)
      throw new Exit(error.message, "Repair the ledger, or restore it from a backup");
    throw error;
  }
}

function hostOffersOrExit<T>(create: () => T): T {
  try {
    return create();
  } catch (error) {
    if (error instanceof HostOffersError) throw new Exit(error.message, "Split the pools between fleets");
    throw error;
  }
}

async function prepareNetworks(networks: readonly NetworkPool[], log: (line: string) => void): Promise<void> {
  for (const pool of networks) {
    try {
      const report = await pool.prepare();
      if (report.created.length > 0) log(`created the guest networks ${report.created.join(", ")}`);
      for (const finding of report.findings) log(`network ${finding.level}: ${finding.detail}`);
    } catch (error) {
      log(`could not prepare the guest networks: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}

function stopSignal(): Promise<void> {
  return new Promise((resolve) => {
    const stop = () => {
      for (const signal of STOP_SIGNALS) process.off(signal, stop);
      resolve();
    };
    for (const signal of STOP_SIGNALS) process.on(signal, stop);
  });
}
