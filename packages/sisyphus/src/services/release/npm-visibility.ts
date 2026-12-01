import { dirname } from "node:path";
import { Exit } from "@r5n/cli-core";
import type { ReleaseLedgerData } from "../release-ledger";
import { getScopeRegistryArgs, parseJson, readPublishedPackage } from "./npm-registry";

const MILLISECONDS_PER_SECOND = 1000;
const POLL_INTERVAL_MS = 5000;
const MIN_PROBE_TIMEOUT_MS = 5000;
const NOT_FOUND_CODE = "E404";

export type NpmVisibilityState = "error" | "mismatch" | "pending" | "visible";

export type NpmVisibility = {
  name: string;
  registry: string;
  state: NpmVisibilityState;
  version: string;
  detail?: string;
};

type ProbeResult = { state: NpmVisibilityState; detail?: string };

type VisibilityTarget = { cwd: string; integrity: string; name: string; registry: string; version: string };

export function resolveNpmVisibilityTimeout(value: unknown): number {
  if (value === undefined) return 0;
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) return value;
  throw new Exit(
    `Invalid release.npmVisibilityTimeout: ${JSON.stringify(value)}`,
    "Use a whole number of seconds, or 0 to skip the registry visibility check",
  );
}

export async function awaitNpmVisibility(ledger: ReleaseLedgerData, timeoutSeconds: number): Promise<NpmVisibility[]> {
  const targets = timeoutSeconds > 0 ? collectTargets(ledger) : [];
  if (targets.length === 0) return [];

  const deadline = Date.now() + timeoutSeconds * MILLISECONDS_PER_SECOND;
  const results = new Map<string, ProbeResult>();
  let pending = targets;
  while (pending.length > 0) {
    const probes = await Promise.all(pending.map((target) => probe(target, deadline)));
    for (const [index, target] of pending.entries()) {
      const result = probes[index];
      if (result) results.set(target.name, result);
    }
    pending = pending.filter((target) => results.get(target.name)?.state === "pending");
    const remaining = deadline - Date.now();
    if (pending.length === 0 || remaining <= 0) break;
    await Bun.sleep(Math.min(POLL_INTERVAL_MS, remaining));
  }

  return targets.map(({ name, registry, version }) => {
    const result = results.get(name) ?? { state: "pending" };
    return { name, registry, version, ...result };
  });
}

export function describeNpmVisibility(results: readonly NpmVisibility[], timeoutSeconds: number): string[] {
  return results
    .filter((result) => result.state !== "visible")
    .map((result) => {
      const spec = `${result.name}@${result.version}`;
      if (result.state === "mismatch") {
        return `${spec} on ${result.registry} does not match the integrity of the published artifact`;
      }
      if (result.state === "error") return `${spec} could not be checked on ${result.registry}: ${result.detail}`;
      return `${spec} is not visible on ${result.registry} after ${timeoutSeconds}s; npm may still be processing or holding it`;
    });
}

function collectTargets(ledger: ReleaseLedgerData): VisibilityTarget[] {
  return ledger.packages.flatMap((pkg) => {
    const artifact = ledger.artifacts[pkg.name];
    const registry = ledger.operations.npmRegistries[pkg.name];
    const published = ledger.operations.npm[pkg.name]?.state === "completed";
    return published && artifact && registry
      ? [{ cwd: dirname(pkg.file), integrity: artifact.integrity, name: pkg.name, registry, version: pkg.newVersion }]
      : [];
  });
}

async function probe(target: VisibilityTarget, deadline: number): Promise<ProbeResult> {
  const spec = `${target.name}@${target.version}`;
  const timeout = Math.max(deadline - Date.now(), MIN_PROBE_TIMEOUT_MS);
  const subprocess = Bun.spawn(
    [
      "npm",
      "view",
      spec,
      "--json",
      "--prefer-online",
      "--registry",
      target.registry,
      ...getScopeRegistryArgs(target.name, target.registry),
      `--fetch-timeout=${timeout}`,
      "--fetch-retries=0",
    ],
    { cwd: target.cwd, stderr: "pipe", stdin: "ignore", stdout: "pipe", timeout },
  );
  const [exitCode, stdout, stderr] = await Promise.all([
    subprocess.exited,
    new Response(subprocess.stdout).text(),
    new Response(subprocess.stderr).text(),
  ]);
  if (subprocess.signalCode || (exitCode !== 0 && `${stdout}${stderr}`.includes(NOT_FOUND_CODE))) {
    return { state: "pending" };
  }
  if (exitCode !== 0) return { detail: stderr.trim().split("\n")[0] || `exit ${exitCode}`, state: "error" };

  const published = readPublishedPackage(parseJson(stdout));
  if (!published || published.name !== target.name || published.version !== target.version) {
    return { state: "pending" };
  }
  return { state: published.integrity === target.integrity ? "visible" : "mismatch" };
}
