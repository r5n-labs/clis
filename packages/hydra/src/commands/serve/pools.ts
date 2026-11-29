import { join } from "node:path";
import type { FleetConfig, PoolConfig } from "../../config/pools";
import { NO_CEILING, poolNeeds } from "../../config/pools";
import { appleContainerDriver, type NetworkPool } from "../../drivers/apple-container";
import type { HostFacts } from "../../drivers/host";
import { resolveDriver } from "../../drivers/select";
import { defaultTartStore, tartDriver } from "../../drivers/tart/driver";
import { TartError } from "../../drivers/tart/tool";
import type { DriverId, SlotDriver, SlotSpec } from "../../drivers/types";
import type { GitHubClient } from "../../github/client";
import { createQueuedJobReader } from "../../github/queued-jobs";
import { createScaleSetClient, type ScaleSetClient } from "../../github/scaleset";
import { MAX_CAPACITY } from "../../github/scaleset/session";
import { type GoldenRecord, goldenIntact, promotedGolden, readGoldens, variantFor } from "../../images/goldens";
import type { ImageArch } from "../../images/pins";
import { latestImage } from "../../images/records";
import type { ScaleSetRecords } from "../../pools/scale-sets";
import { parseGitHubUrl } from "../../providers/github-url";
import {
  createPollDemand,
  createScaleSetDemand,
  type DemandHooks,
  type DemandSource,
  type SlotLedger,
} from "../../supervisor";

export type PoolPlan = {
  drivers: Record<string, SlotDriver>;
  images: Record<string, string>;
  networks: NetworkPool[];
  unavailable: Record<string, string>;
};

export type DemandWiring = DemandHooks & {
  apiUrl: string;
  capacity(pool: string): number;
  github: GitHubClient;
  ledger: SlotLedger;
  records: ScaleSetRecords;
  scaleSetClient?(url: string): ScaleSetClient;
};

const HOST_ARCH: Partial<Record<string, ImageArch>> = { arm64: "arm64", x86_64: "amd64" };
const TART_STATE_DIR = "tart";
const SECRET_GOLDEN_CHECK_MS = 60 * 60_000;

export function planPools(
  fleet: FleetConfig,
  pools: Readonly<Record<string, PoolConfig>>,
  facts: HostFacts,
  home: string,
): PoolPlan {
  const plan: PoolPlan = { drivers: {}, images: {}, networks: [], unavailable: {} };
  const built = new Map<DriverId, SlotDriver | string>();
  for (const [pool, config] of Object.entries(pools)) {
    const resolution = resolveDriver(config.driver, poolNeeds(config), facts);
    if (resolution.kind === "refused") {
      plan.unavailable[pool] = resolution.refusals.map((refusal) => refusal.detail).join("; ");
      continue;
    }
    const id = resolution.driver;
    if (!built.has(id)) built.set(id, buildDriver(id, fleet, plan, home));
    const driver = built.get(id);
    if (typeof driver === "string") {
      plan.unavailable[pool] = driver;
      continue;
    }
    if (driver) plan.drivers[pool] = driver;
    const image = id === "tart" ? tartGolden(home, config) : linuxImage(home, facts, config);
    if (typeof image === "object") plan.images[pool] = "reference" in image ? image.reference : image.name;
    else plan.unavailable[pool] = image;
  }
  return plan;
}

export function demandSources(
  pools: Readonly<Record<string, PoolConfig>>,
  plan: PoolPlan,
  wiring: DemandWiring,
): Record<string, DemandSource> {
  const scaleSetClient = wiring.scaleSetClient ?? scaleSetClients(wiring.apiUrl, wiring.github);
  const sources: Record<string, DemandSource> = {};
  for (const [pool, config] of Object.entries(pools)) {
    if (plan.unavailable[pool] !== undefined) continue;
    const hooks: DemandHooks = { alert: wiring.alert, onDemand: wiring.onDemand };
    if (config.demand === "scaleset") {
      const record = wiring.records[pool];
      if (!record) {
        plan.unavailable[pool] =
          `no scale set is recorded for it; hydra pool set ${pool} --demand scaleset creates one`;
        continue;
      }
      sources[pool] = createScaleSetDemand({
        ...hooks,
        capacity: () => wiring.capacity(pool),
        client: scaleSetClient(config.url),
        labels: config.labels,
        ownerName: record.name,
        pool,
        runnerGroupId: record.runnerGroupId,
        scaleSetId: record.id,
      });
      continue;
    }
    const target = parseGitHubUrl(config.url);
    if (target.kind === "org") {
      plan.unavailable[pool] = "Hydra polls the queued jobs of repository pools only; give it scale-set demand";
      continue;
    }
    sources[pool] = createPollDemand({
      ...hooks,
      capacity: () => (config.ceiling === NO_CEILING ? MAX_CAPACITY : config.ceiling),
      github: wiring.github,
      labels: config.labels,
      pool,
      reader: createQueuedJobReader({
        client: wiring.github,
        labels: config.labels,
        repositories: async () => [{ owner: target.owner, repo: target.repo }],
      }),
      slots: () => wiring.ledger.slots(),
      url: config.url,
    });
  }
  return sources;
}

export function scaleSetClients(apiUrl: string, github: GitHubClient): (url: string) => ScaleSetClient {
  const clients = new Map<string, ScaleSetClient>();
  return (url) => {
    const known = clients.get(url);
    if (known) return known;
    const client = createScaleSetClient({ apiUrl, github, url });
    clients.set(url, client);
    return client;
  };
}

export function slotSpec(
  pools: Readonly<Record<string, PoolConfig>>,
  images: Readonly<Record<string, string>>,
): (pool: string, name: string) => SlotSpec {
  return (pool, name) => {
    const config = pools[pool];
    const image = images[pool];
    if (!config || image === undefined) throw new Error(`Pool ${pool} has no image to start ${name} from`);
    return {
      ...config.resources,
      docker: (config.docker ?? "none") !== "none",
      foreignArch: config.foreignArch ?? false,
      guestOs: config.guestOs,
      image,
      name,
      pool,
      secretBearing: config.secretBearing ?? false,
    };
  };
}

function buildDriver(id: DriverId, fleet: FleetConfig, plan: PoolPlan, home: string): SlotDriver | string {
  if (id === "tart") {
    return tartDriver({ checkImage: goldenCheck(home), fleet: { id: fleet.id, stateDir: join(home, TART_STATE_DIR) } });
  }
  if (id !== "apple-container") return `This version of Hydra does not include the ${id} driver`;
  if (!fleet.networks)
    return "fleet.networks is not set, and the apple-container driver takes its guests' networks from it";
  const driver = appleContainerDriver({ fleet: { dns: fleet.dns, id: fleet.id, networks: fleet.networks } });
  plan.networks.push(driver.networks());
  return driver;
}

function tartGolden(home: string, config: PoolConfig): GoldenRecord | string {
  const variant = variantFor(config.secretBearing ?? false);
  const golden = promotedGolden(home, config.guestOs, variant);
  if (golden) return golden;
  const kind = `${variant === "secret" ? "secret-bearing " : ""}${config.guestOs} golden`;
  const build = `hydra image build ${config.guestOs === "macos" ? "macos" : "tart-linux"}${variant === "secret" ? " --secret-bearing" : ""}`;
  return `no ${kind} is promoted; run ${build} --base <image@sha256:digest>, then hydra image promote`;
}

function goldenCheck(home: string): (image: string, secretBearing: boolean) => Promise<void> {
  const checked = new Map<string, number>();
  return async (image, secretBearing) => {
    const last = checked.get(image);
    if (!secretBearing || (last !== undefined && Date.now() - last < SECRET_GOLDEN_CHECK_MS)) return;
    const record = readGoldens(home).find((golden) => golden.name === image && golden.status === "promoted");
    if (!record || !(await goldenIntact(defaultTartStore(), record))) {
      throw new TartError(
        "refused-config",
        "clone",
        image,
        "the golden is no longer promoted or its disk no longer matches the hashes recorded at build",
      );
    }
    checked.set(image, Date.now());
  };
}

function linuxImage(home: string, facts: HostFacts, config: PoolConfig) {
  const arch = HOST_ARCH[facts.arch];
  if (!arch) return `Hydra builds no Linux image for ${facts.arch} hosts`;
  const docker = (config.docker ?? "none") !== "none";
  const image = latestImage(home, arch, docker ? "docker" : "plain");
  return (
    image ??
    `no ${docker ? "Docker " : ""}Linux image is recorded; run hydra image build linux${docker ? " --docker" : ""}`
  );
}
