import { dirname } from "node:path";
import { resolveNpmAccess } from "@r5n/tools/scripts/npm-access";
import type { Package } from "../../domain";
import { prepareNpmArtifacts } from "./npm-artifacts";
import { readPackedManifest } from "./npm-pack";
import { reconcileNpmPublication } from "./npm-reconcile";
import { getScopeRegistryArgs } from "./npm-registry";
import { runInContext } from "./run";
import {
  crossIrreversibleBoundary,
  getPackageSetKey,
  type PreparedNpmPackage,
  type ReleaseSession,
  requireLedger,
} from "./session";

export async function publishToNpm(session: ReleaseSession, packages: Package[]): Promise<void> {
  if (session.options.dryRun) return;

  if (session.npm.prepared?.key !== getPackageSetKey(packages)) {
    await prepareNpmArtifacts(session, packages);
  }

  const preparedPackages = session.npm.prepared?.packages ?? [];
  if (preparedPackages.length === 0) return;

  try {
    for (const prepared of preparedPackages) {
      await publishPreparedPackage(session, prepared);
    }
  } finally {
    session.npm.prepared = null;
  }
}

async function publishPreparedPackage(session: ReleaseSession, prepared: PreparedNpmPackage): Promise<void> {
  const ledger = requireLedger(session, `publish ${prepared.pkg.name}`);
  const operation = ledger.data.operations.npm[prepared.pkg.name];
  if (!operation) throw new Error(`Npm operation is not configured for ${prepared.pkg.name}`);
  if (operation.state === "completed") return;

  if (operation.state === "started") {
    await reconcileNpmPublication(ledger, prepared.pkg, () => publishPackage(session, prepared));
    return;
  }

  await ledger.verifyArtifact(prepared.pkg.name);
  await ledger.setPhase("external");
  await ledger.markNpm(prepared.pkg.name, "started");
  crossIrreversibleBoundary(session, "npm publication");
  await publishPackage(session, prepared);
  await ledger.markNpm(prepared.pkg.name, "completed");
}

async function publishPackage(session: ReleaseSession, prepared: PreparedNpmPackage): Promise<void> {
  const ledger = requireLedger(session, `publish ${prepared.pkg.name}`);
  const tag = ledger.data.options.npmTag;
  const access = resolveNpmAccess(await readPackedManifest(prepared.artifactPath));
  const registry = ledger.data.operations.npmRegistries[prepared.pkg.name];
  if (!registry) throw new Error(`Npm registry is not configured for ${prepared.pkg.name}`);
  const scopeRegistryArgs = getScopeRegistryArgs(prepared.pkg.name, registry);
  await runInContext(
    () =>
      Bun.$`npm publish ${prepared.artifactPath} --tag ${tag} --access ${access} --ignore-scripts --registry ${registry} ${scopeRegistryArgs}`
        .cwd(dirname(prepared.pkg.file))
        .quiet(),
    `Failed to publish ${prepared.pkg.name}`,
  );
}
