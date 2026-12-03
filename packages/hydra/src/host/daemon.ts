import { mkdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { errorMessage } from "@r5n/cli-core";
import { type HostFirewall, offNetStatus } from "../net/pf-firewall";
import { admit, cpuLimit, gib, type Hold, refusal, totals, type Waiting } from "./admission";
import { type HostBudget, ownershipProblem } from "./budget";
import { type Lease, type LeaseRequest, leaseFilePath, loadLeases, sameRequest, saveLeases } from "./leases";
import { diskState, type LiveReading, type LiveSource } from "./live";
import { createOfferBook, type OfferRequest, type PoolOffer } from "./offers";
import { failed, HostProtocolError, type HostRequest, type HostStatus, parseRequest } from "./protocol";
import { type LineConnection, type LineServer, listenLines } from "./socket";

export type UidOf = (account: string) => Promise<number>;

export type HostDaemonOptions = {
  budget: HostBudget;
  firewall?: HostFirewall;
  firewallTickMs?: number;
  live: LiveSource;
  log: (line: string) => void;
  now?: () => number;
  tickMs?: number;
  uidOf: UidOf;
};

export type HostDaemon = { leases(): readonly Lease[]; socketPath(fleet: string): string; stop(): Promise<void> };

export class HostDaemonError extends Error {
  readonly _tag = "HostDaemonError";

  constructor(
    message: string,
    readonly hint: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "HostDaemonError";
  }
}

type Pending = Waiting & { connection: LineConnection; replyId: number; since: number };

const TICK_MS = 10_000;
const FIREWALL_TICK_MS = 60_000;
const NET_STATUS_MAX_AGE_MS = 5000;
const FENCED_CLASS = "linux";
const SCHEDULE_DELAY_MS = 20;
const MAX_WAITING_PER_FLEET = 1024;
const STATE_DIR_MODE = 0o700;
const SOCKET_DIR_MODE = 0o755;
const ID_TIMEOUT_MS = 10_000;
const MS_PER_SECOND = 1000;
const ROOT_UID = 0;
const UID_PATTERN = /^\d+$/;

function socketPath(budget: HostBudget, fleet: string): string {
  return join(budget.socketDir, `${fleet}.sock`);
}

export async function startHostDaemon(options: HostDaemonOptions): Promise<HostDaemon> {
  const { budget, firewall, log } = options;
  const now = options.now ?? Date.now;
  prepareDirectory(budget.stateDir, STATE_DIR_MODE);
  prepareDirectory(budget.socketDir, SOCKET_DIR_MODE);
  const leaseFile = leaseFilePath(budget.stateDir);
  let leases = loadLeases(leaseFile);
  const unknownFleets = [...new Set(leases.map((lease) => lease.fleet))].filter((fleet) => !budget.fleets[fleet]);
  if (unknownFleets.length > 0) {
    throw new HostDaemonError(
      `${leaseFile} holds leases of fleets the host budget does not list: ${unknownFleets.join(", ")}`,
      "Add those fleets back to the budget, or remove their leases once their guests are gone",
    );
  }
  let live = await options.live();
  let reading: Promise<LiveReading> | undefined;
  const readLive = (): Promise<LiveReading> => {
    reading ??= options
      .live()
      .then((next) => {
        live = next;
        return next;
      })
      .finally(() => {
        reading = undefined;
      });
    return reading;
  };
  const uids: [string, number][] = [];
  for (const [id, fleet] of Object.entries(budget.fleets)) uids.push([id, await options.uidOf(fleet.account)]);

  const waiting: Pending[] = [];
  const offerBook = createOfferBook();
  const reported = new Set<string>();
  let holds = new Map<number, Hold>();
  let sequence = 0;
  let scheduled: ReturnType<typeof setTimeout> | undefined;
  let running = false;
  let rerun = false;
  const stamp = (line: string) => log(`${new Date(now()).toISOString()} ${line}`);
  const persist = (next: Lease[]) => {
    saveLeases(leaseFile, next);
    leases = next;
  };

  const schedule = () => {
    if (scheduled || waiting.length === 0) return;
    scheduled = setTimeout(() => {
      scheduled = undefined;
      runAdmission().catch((error: unknown) => stamp(`admission failed: ${errorMessage(error)}`));
    }, SCHEDULE_DELAY_MS);
  };

  const runAdmission = async () => {
    if (running) {
      rerun = true;
      return;
    }
    running = true;
    try {
      do {
        rerun = false;
        if (waiting.length === 0) return;
        try {
          await readLive();
        } catch (error) {
          const reason = `the host's live state cannot be read (${errorMessage(error)})`;
          holds = new Map(waiting.map((entry) => [entry.seq, { reason, scope: "shared" }]));
          stamp(`granted nothing: ${reason}`);
          return;
        }
        const fence = fenceReason();
        const open = fence ? waiting.filter((entry) => entry.request.class !== FENCED_CLASS) : waiting;
        const pass = admit(open, { budget, leases, live, now: now() });
        holds = pass.held;
        if (fence) {
          for (const entry of waiting) {
            if (entry.request.class === FENCED_CLASS) holds.set(entry.seq, { reason: fence, scope: "own" });
          }
        }
        if (pass.granted.length === 0) continue;
        try {
          persist([...leases, ...pass.granted.map((grant) => grant.lease)]);
        } catch (error) {
          stamp(`granted nothing: ${errorMessage(error)}`);
          return;
        }
        for (const grant of pass.granted) {
          const [entry] = waiting.splice(
            waiting.findIndex((other) => other.seq === grant.seq),
            1,
          );
          entry?.connection.send({ id: entry.replyId, lease: grant.lease, ok: true });
          stamp(`granted ${describe(grant.lease.fleet, grant.lease)}`);
        }
      } while (rerun);
    } finally {
      running = false;
    }
  };

  const fenceReason = (): string | undefined => {
    const net = firewall?.status();
    if (!net || net.enforced) return undefined;
    const problem = net.findings.find((finding) => finding.level === "error")?.detail;
    return `the pf anchor ${net.anchor} to hold${problem ? ` (${problem})` : ""}`;
  };

  const checkFirewall = async (active: HostFirewall) => {
    const before = active.status();
    const after = await active.check();
    if (after.enforced !== before.enforced || before.checkedAt === null) {
      stamp(`the pf anchor ${after.anchor} ${after.enforced ? "holds" : "does not hold; no linux guest is admitted"}`);
    }
    const seen = new Set(before.findings.map((finding) => finding.detail));
    for (const finding of after.findings) {
      if (!seen.has(finding.detail)) stamp(`pf ${finding.level}: ${finding.detail}`);
    }
    schedule();
  };

  const offersOf = (fleet: string): PoolOffer[] => {
    const open = fenceReason() ? (request: LeaseRequest) => request.class !== FENCED_CLASS : undefined;
    return offerBook.offers({ fleet, open, state: { budget, leases, live, now: now() }, waiting });
  };

  const offer = async (fleet: string, connection: LineConnection, id: number, pools: readonly OfferRequest[]) => {
    offerBook.report(fleet, pools, now());
    try {
      await readLive();
    } catch (error) {
      connection.send(failed(id, "unavailable", `the host's live state cannot be read (${errorMessage(error)})`));
      return;
    }
    connection.send({ id, offers: offersOf(fleet), ok: true });
  };

  const netStatus = async (connection: LineConnection, id: number) => {
    const net = firewall
      ? await firewall.check(NET_STATUS_MAX_AGE_MS)
      : offNetStatus("this host daemon loads no pf anchor");
    connection.send({ id, net, ok: true });
  };

  const lease = (fleet: string, connection: LineConnection, id: number, request: LeaseRequest) => {
    const held = leases.find((other) => other.fleet === fleet && other.slot === request.slot);
    if (held) {
      connection.send(
        sameRequest(held, request)
          ? { id, lease: held, ok: true }
          : failed(id, "conflict", `slot ${request.slot} already holds a lease with other resources`),
      );
      return;
    }
    if (waiting.some((other) => other.fleet === fleet && other.request.slot === request.slot)) {
      connection.send(failed(id, "conflict", `slot ${request.slot} already waits for a lease`));
      return;
    }
    const refused = refusal(fleet, request, budget, live.cores);
    if (refused) {
      stamp(`refused ${describe(fleet, request)}: ${refused}`);
      connection.send(failed(id, "refused", refused));
      return;
    }
    if (waiting.filter((other) => other.fleet === fleet).length >= MAX_WAITING_PER_FLEET) {
      connection.send(failed(id, "busy", `fleet ${fleet} already has ${MAX_WAITING_PER_FLEET} requests waiting`));
      return;
    }
    offerBook.claim(fleet, request.pool, now());
    waiting.push({ connection, fleet, replyId: id, request, seq: sequence++, since: now() });
    schedule();
  };

  const release = (fleet: string, connection: LineConnection, id: number, slot: string) => {
    const index = waiting.findIndex((other) => other.fleet === fleet && other.request.slot === slot);
    if (index >= 0) {
      const [entry] = waiting.splice(index, 1);
      entry?.connection.send(failed(entry.replyId, "withdrawn", `the lease request for ${slot} was withdrawn`));
      connection.send({ id, ok: true, released: false, withdrawn: true });
      schedule();
      return;
    }
    const held = leases.find((other) => other.fleet === fleet && other.slot === slot);
    if (!held) {
      connection.send({ id, ok: true, released: false, withdrawn: false });
      return;
    }
    try {
      persist(leases.filter((other) => other !== held));
    } catch (error) {
      connection.send(failed(id, "unavailable", errorMessage(error)));
      return;
    }
    stamp(`released ${describe(fleet, held)}`);
    connection.send({ id, ok: true, released: true, withdrawn: false });
    schedule();
  };

  const report = (fleet: string, connection: LineConnection, id: number, slots: readonly LeaseRequest[]) => {
    const own = leases.filter((other) => other.fleet === fleet);
    const grantedAt = new Date(now()).toISOString();
    const adopted: Lease[] = slots
      .filter((slot) => !own.some((other) => other.slot === slot.slot))
      .map((slot) => ({ ...slot, fleet, grantedAt, origin: "adopted" }));
    if (adopted.length > 0) {
      try {
        persist([...leases, ...adopted]);
      } catch (error) {
        connection.send(failed(id, "unavailable", errorMessage(error)));
        return;
      }
    }
    for (const entry of adopted) {
      stamp(`adopted ${describe(fleet, entry)}`);
      const index = waiting.findIndex((other) => other.fleet === fleet && other.request.slot === entry.slot);
      const [pending] = index >= 0 ? waiting.splice(index, 1) : [];
      pending?.connection.send({ id: pending.replyId, lease: entry, ok: true });
    }
    reported.add(fleet);
    const listed = new Set(slots.map((slot) => slot.slot));
    const unlisted = own.filter((other) => !listed.has(other.slot)).map((other) => other.slot);
    connection.send({ adopted: adopted.map((entry) => entry.slot), id, ok: true, unlisted });
  };

  const status = async (fleet: string, connection: LineConnection, id: number) => {
    await readLive().catch(() => live);
    connection.send({ id, ok: true, status: snapshot(fleet) });
  };

  const snapshot = (fleet: string): HostStatus => {
    const config = budget.fleets[fleet] as HostBudget["fleets"][string];
    return {
      budget: { cpus: cpuLimit(budget, live.cores), macosVmCap: budget.macosVmCap, memoryMiB: budget.memoryMiB },
      committed: totals(leases),
      disk: diskState(live.diskFreeGiB, budget.disk),
      fleet: { ...config, id: fleet, reported: reported.has(fleet) },
      leases: leases.filter((other) => other.fleet === fleet),
      live,
      offers: offersOf(fleet),
      others: totals(leases.filter((other) => other.fleet !== fleet)),
      waiting: waiting
        .filter((entry) => entry.fleet === fleet)
        .map((entry) => ({
          class: entry.request.class,
          hold: holds.get(entry.seq)?.reason ?? null,
          pool: entry.request.pool,
          since: new Date(entry.since).toISOString(),
          slot: entry.request.slot,
        })),
    };
  };

  const handle = (fleet: string, connection: LineConnection, text: string) => {
    let request: HostRequest;
    try {
      request = parseRequest(text);
    } catch (error) {
      if (!(error instanceof HostProtocolError)) throw error;
      connection.send(failed(error.id, "invalid", error.message));
      return;
    }
    switch (request.op) {
      case "lease":
        return lease(fleet, connection, request.id, request.request);
      case "net.status":
        return netStatus(connection, request.id).catch((error: unknown) =>
          connection.send(failed(request.id, "unavailable", errorMessage(error))),
        );
      case "offer":
        return offer(fleet, connection, request.id, request.pools).catch((error: unknown) =>
          connection.send(failed(request.id, "unavailable", errorMessage(error))),
        );
      case "release":
        return release(fleet, connection, request.id, request.slot);
      case "report":
        return report(fleet, connection, request.id, request.slots);
      case "status":
        return status(fleet, connection, request.id).catch((error: unknown) =>
          connection.send(failed(request.id, "unavailable", errorMessage(error))),
        );
    }
  };

  const withdraw = (connection: LineConnection) => {
    const gone = waiting.filter((entry) => entry.connection === connection);
    if (gone.length === 0) return;
    for (const entry of gone) waiting.splice(waiting.indexOf(entry), 1);
    stamp(`withdrew ${gone.length} waiting request${gone.length === 1 ? "" : "s"}: the fleet closed its connection`);
    schedule();
  };

  const servers: LineServer[] = [];
  const stopServers = () => Promise.all(servers.map((server) => server.close()));
  try {
    for (const [fleet, uid] of uids) {
      servers.push(
        await listenLines(socketPath(budget, fleet), uid, {
          closed: withdraw,
          line: (connection, text) => handle(fleet, connection, text),
        }),
      );
    }
  } catch (error) {
    await stopServers();
    throw new HostDaemonError(
      `Could not open the fleet sockets: ${errorMessage(error)}`,
      "Run hydra host serve as root",
      { cause: error },
    );
  }
  const guardFirewall = (active: HostFirewall) =>
    checkFirewall(active).catch((error: unknown) => stamp(`pf check failed: ${errorMessage(error)}`));
  if (firewall) await guardFirewall(firewall);
  const tick = setInterval(schedule, options.tickMs ?? TICK_MS);
  const firewallTick = firewall
    ? setInterval(() => guardFirewall(firewall), options.firewallTickMs ?? FIREWALL_TICK_MS)
    : undefined;
  stamp(`serving ${uids.length} fleet${uids.length === 1 ? "" : "s"} with ${leases.length} recorded leases`);

  return {
    leases: () => leases,
    socketPath: (fleet) => socketPath(budget, fleet),
    stop: async () => {
      clearInterval(tick);
      clearInterval(firewallTick);
      clearTimeout(scheduled);
      waiting.splice(0);
      await stopServers();
    },
  };
}

export async function accountUid(account: string): Promise<number> {
  const proc = spawnId(account);
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  const printed = stdout.trim();
  if (exitCode === 0 && proc.signalCode === null && UID_PATTERN.test(printed)) return Number(printed);
  throw new HostDaemonError(
    `The account ${account} has no user id (${idFailure(exitCode, proc.signalCode, stderr)})`,
    "Create the fleet's account, or correct its account in the host budget",
  );
}

export function distinctAccountUids(uidOf: UidOf): UidOf {
  const accounts = new Map<number, string>();
  return async (account) => {
    const uid = await uidOf(account);
    if (uid === ROOT_UID) {
      throw new HostDaemonError(`The account ${account} is root`, "Give each fleet its own unprivileged account");
    }
    const other = accounts.get(uid);
    if (other !== undefined && other !== account) {
      throw new HostDaemonError(
        `The accounts ${other} and ${account} share the user id ${uid}, so each could use the other's socket`,
        "Give each fleet an account with its own user id",
      );
    }
    accounts.set(uid, account);
    return uid;
  };
}

function spawnId(account: string) {
  try {
    return Bun.spawn(["id", "-u", account], {
      killSignal: "SIGKILL",
      stderr: "pipe",
      stdin: "ignore",
      stdout: "pipe",
      timeout: ID_TIMEOUT_MS,
    });
  } catch (error) {
    throw new HostDaemonError(
      `Could not look up the account ${account}: ${errorMessage(error)}`,
      "Put the id tool on the daemon's PATH",
      { cause: error },
    );
  }
}

function idFailure(exitCode: number, signal: NodeJS.Signals | number | null, stderr: string): string {
  if (signal !== null) return `id was stopped by ${signal} after at most ${ID_TIMEOUT_MS / MS_PER_SECOND} s`;
  if (exitCode === 0) return "id printed no user id";
  return stderr.trim() || `id exited with code ${exitCode}`;
}

function prepareDirectory(path: string, mode: number): void {
  try {
    mkdirSync(path, { mode, recursive: true });
  } catch (error) {
    throw new HostDaemonError(`Could not create ${path}: ${errorMessage(error)}`, "Run hydra host serve as root", {
      cause: error,
    });
  }
  const problem = ownershipProblem(statSync(path), "directory");
  if (problem) throw new HostDaemonError(`${path} ${problem}`, `Fix the owner and mode of ${path}`);
}

function describe(fleet: string, request: LeaseRequest): string {
  return `${fleet}/${request.slot} (${request.pool}, ${request.class}, ${request.cpus} vCPU, ${gib(request.memoryMiB)}, ${request.diskGiB} GiB disk)`;
}
