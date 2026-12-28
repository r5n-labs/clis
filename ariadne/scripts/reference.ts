import { agentQueries } from "./reference-agents";
import { approvalQueries } from "./reference-approvals";
import { approveQueries } from "./reference-approve";
import { cliQueries } from "./reference-cli";
import { commandQueries } from "./reference-commands";
import { decisionQueries } from "./reference-decisions";
import { doctorSetupQueries } from "./reference-doctor-setup";
import { echoQueries } from "./reference-echo";
import { formatQueries } from "./reference-formats";
import { gateQueries } from "./reference-gates";
import { gitQueries } from "./reference-git";
import { guardQueries } from "./reference-guard";
import { helpQueries } from "./reference-help";
import { hookEventQueries } from "./reference-hook-events";
import { hookQueries } from "./reference-hooks";
import { importQueries } from "./reference-import";
import { installQueries } from "./reference-install";
import { installSigningQueries } from "./reference-install-signing";
import { installationQueries } from "./reference-installation";
import { journalQueries } from "./reference-journal";
import { type Query, query } from "./reference-kit";
import { lockQueries } from "./reference-locks";
import { loopQueries } from "./reference-loop";
import { managedQueries } from "./reference-managed";
import { markdownQueries } from "./reference-markdown";
import { memoryQueries } from "./reference-memory";
import { memoryCommandQueries } from "./reference-memory-commands";
import { noteQueries } from "./reference-note";
import { notifyQueries } from "./reference-notify";
import { patternQueries } from "./reference-patterns";
import { permissionQueries } from "./reference-permission";
import { policyQueries } from "./reference-policy";
import { presenceQueries } from "./reference-presence";
import { privacyQueries } from "./reference-privacy";
import { processQueries } from "./reference-processes";
import { programQueries } from "./reference-program";
import { queueQueries } from "./reference-queue";
import { recordQueries } from "./reference-records";
import { refreshQueries } from "./reference-refresh";
import { reviewQueries } from "./reference-review";
import { reviewProgramQueries } from "./reference-review-runs";
import { runQueries } from "./reference-run";
import { searchQueries } from "./reference-search";
import { settingsQueries } from "./reference-settings";
import { setupQueries } from "./reference-setup";
import { shellQueries } from "./reference-shell";
import { signingQueries } from "./reference-signing";
import { sleepQueries } from "./reference-sleep";
import { snapshotQueries } from "./reference-snapshots";
import { spellingQueries } from "./reference-spelling";
import { storeQueries } from "./reference-store";
import { taskQueries } from "./reference-tasks";
import { textQueries } from "./reference-text";
import { trustQueries } from "./reference-trust";
import { updateQueries } from "./reference-update";
import { valueQueries } from "./reference-values";
import { verifyQueries } from "./reference-verify";
import { watchQueries } from "./reference-watch";
import { workflowQueries } from "./reference-workflow";
import { yamlQueries } from "./reference-yaml";

const queries: Record<string, Query> = {
  ...agentQueries,
  ...approvalQueries,
  ...approveQueries,
  ...cliQueries,
  ...commandQueries,
  ...decisionQueries,
  ...echoQueries,
  ...formatQueries,
  ...gateQueries,
  ...gitQueries,
  ...guardQueries,
  ...helpQueries,
  ...hookEventQueries,
  ...hookQueries,
  ...importQueries,
  ...doctorSetupQueries,
  ...installQueries,
  ...installSigningQueries,
  ...installationQueries,
  ...journalQueries,
  ...lockQueries,
  ...loopQueries,
  ...managedQueries,
  ...markdownQueries,
  ...memoryQueries,
  ...memoryCommandQueries,
  ...noteQueries,
  ...notifyQueries,
  ...patternQueries,
  ...permissionQueries,
  ...policyQueries,
  ...presenceQueries,
  ...privacyQueries,
  ...processQueries,
  ...programQueries,
  ...queueQueries,
  ...recordQueries,
  ...reviewQueries,
  ...reviewProgramQueries,
  ...runQueries,
  ...searchQueries,
  ...settingsQueries,
  ...setupQueries,
  ...shellQueries,
  ...signingQueries,
  ...sleepQueries,
  ...snapshotQueries,
  ...spellingQueries,
  ...storeQueries,
  ...taskQueries,
  ...textQueries,
  ...trustQueries,
  ...refreshQueries,
  ...updateQueries,
  ...valueQueries,
  ...verifyQueries,
  ...watchQueries,
  ...workflowQueries,
  ...yamlQueries,
};
const answer = queries[query];
if (!answer) throw new Error(`Unknown query ${query}, expected one of ${Object.keys(queries).join(", ")}`);
process.stdout.write(await answer(), () => process.exit(0));
