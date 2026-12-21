import { type ConfigManager, Exit } from "@r5n/cli-core";
import { Package, Stone } from "../../domain";
import { PROVIDER_REQUEST_FAILED } from "../../providers";
import type { SisyphusConfig } from "../../types";
import { ReleaseLedger, type ReleaseLedgerData } from "../release-ledger";
import { checkoutReleaseCommitFromBase, validateReleaseCommit } from "./commit-tree";
import { validatePublishSources } from "./git-state";
import { ensureLedgerPlan, recoverReleaseCommit } from "./ledger-plan";
import { prepareNpmArtifacts } from "./npm-artifacts";
import { publishToNpm } from "./npm-publish";
import { createProviderReleases } from "./provider-release";
import { pushReleaseRefs } from "./release-push";
import { withReleaseRunLock } from "./run-lock";
import {
  completeRelease,
  createIncompleteReleaseError,
  createReleaseSession,
  getRepositoryRoot,
  hasCrossedIrreversibleBoundary,
  type ReleaseRuntime,
  type ReleaseSession,
  requireLedger,
} from "./session";

export type ResumeResult = { ledger: ReleaseLedgerData | null; packages: Package[]; stones: Stone[] };

function isReconcileRefusal(error: unknown): error is Exit {
  return error instanceof Exit && error._tag !== PROVIDER_REQUEST_FAILED;
}

export async function resumeRelease(
  config: ConfigManager<SisyphusConfig>,
  runtime: ReleaseRuntime,
): Promise<ResumeResult> {
  return withReleaseRunLock(() => resumeLockedRelease(config, runtime));
}

async function resumeLockedRelease(
  config: ConfigManager<SisyphusConfig>,
  runtime: ReleaseRuntime,
): Promise<ResumeResult> {
  const ledger = await ReleaseLedger.loadActive();
  if (!ledger) {
    throw new Exit("No incomplete release found", "Run sis roll to start a release");
  }

  const data = ledger.data;
  const session = createReleaseSession(config, data.options, runtime);
  session.ledger = ledger;
  const packages = data.packages.map(
    (pkg) =>
      new Package({
        file: pkg.file,
        isPrivate: pkg.isPrivate,
        name: pkg.name,
        newVersion: pkg.newVersion,
        version: pkg.oldVersion,
      }),
  );
  const stones = data.stones.map((stone) => Stone.fromJson(stone));
  session.local.createdTags = [...data.releaseTags];

  if (data.phase === "completed") {
    await ledger.complete();
    return { ledger: ledger.data, packages, stones };
  }

  try {
    await recoverReleaseCommit(session, data);
    await checkoutReleaseCommitFromBase(ledger.data);
    await validateReleaseCommit(ledger.data);
    await ensureLedgerPlan(session, packages, stones);
    if (data.options.npm) {
      const needsArtifact = packages.some(
        (pkg) => ledger.data.operations.npm[pkg.name] && !ledger.data.artifacts[pkg.name],
      );
      if (needsArtifact) await validatePublishSources(await getRepositoryRoot(session));
      await prepareNpmArtifacts(session, packages);
    }
    if (ledger.phase === "planned") await ledger.setPhase("local-ready");
    await resumeExternalOperations(session, packages, stones);
    return { ledger: ledger.data, packages, stones };
  } catch (error) {
    if (isReconcileRefusal(error) || !hasCrossedIrreversibleBoundary(session)) throw error;
    throw createIncompleteReleaseError(session, error);
  }
}

async function resumeExternalOperations(session: ReleaseSession, packages: Package[], stones: Stone[]): Promise<void> {
  const ledger = requireLedger(session, "resume external operations");
  if (ledger.phase === "completed") {
    await completeRelease(session);
    return;
  }

  if (ledger.data.operations.push) await pushReleaseRefs(session);
  if (session.options.npm) await publishToNpm(session, packages);
  if (session.options.createRelease) await createProviderReleases(session, stones, packages);
  await completeRelease(session);
}
