import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { resolveReleaseRunLockPath } from "../../src/services/release/run-lock";
import { ReleaseLedger, resolveLedgerPaths } from "../../src/services/release-ledger";
import type { InterloperPlan } from "./release-race";

const plan = JSON.parse(readFileSync(process.argv[2] ?? "", "utf-8")) as InterloperPlan;

if (plan.action.kind === "push") {
  const ledger = await ReleaseLedger.loadActive();
  if (!ledger) throw new Error("Interloper found no active release ledger");
  await ledger.setPhase("external");
  await ledger.markPush("started");
  const refs = (ledger.data.operations.push?.refs ?? []).map((ref) => `${ref.oid}:${ref.destination}`);
  await Bun.$`${plan.realGit} push -q --atomic ${plan.action.remote} ${refs}`.quiet();
}

if (plan.action.kind === "take-over") {
  const { activePath } = await resolveLedgerPaths(process.cwd());
  mkdirSync(dirname(activePath), { recursive: true });
  writeFileSync(activePath, "{}\n");
  rmSync(plan.action.stone);
  writeFileSync(plan.action.config, plan.action.configText);
}

if (plan.action.kind === "drop-run-lock") {
  rmSync(await resolveReleaseRunLockPath());
}
