import { cliQueries } from "./reference-cli";
import { commandQueries } from "./reference-commands";
import { echoQueries } from "./reference-echo";
import { formatQueries } from "./reference-formats";
import { gateQueries } from "./reference-gates";
import { gitQueries } from "./reference-git";
import { guardQueries } from "./reference-guard";
import { journalQueries } from "./reference-journal";
import { type Query, query } from "./reference-kit";
import { lockQueries } from "./reference-locks";
import { markdownQueries } from "./reference-markdown";
import { noteQueries } from "./reference-note";
import { patternQueries } from "./reference-patterns";
import { privacyQueries } from "./reference-privacy";
import { processQueries } from "./reference-processes";
import { recordQueries } from "./reference-records";
import { reviewQueries } from "./reference-review";
import { settingsQueries } from "./reference-settings";
import { storeQueries } from "./reference-store";
import { textQueries } from "./reference-text";
import { valueQueries } from "./reference-values";
import { workflowQueries } from "./reference-workflow";
import { yamlQueries } from "./reference-yaml";

const queries: Record<string, Query> = {
  ...cliQueries,
  ...commandQueries,
  ...echoQueries,
  ...formatQueries,
  ...gateQueries,
  ...gitQueries,
  ...guardQueries,
  ...journalQueries,
  ...lockQueries,
  ...markdownQueries,
  ...noteQueries,
  ...patternQueries,
  ...privacyQueries,
  ...processQueries,
  ...recordQueries,
  ...reviewQueries,
  ...settingsQueries,
  ...storeQueries,
  ...textQueries,
  ...valueQueries,
  ...workflowQueries,
  ...yamlQueries,
};
const answer = queries[query];
if (!answer) throw new Error(`Unknown query ${query}, expected one of ${Object.keys(queries).join(", ")}`);
process.stdout.write(await answer(), () => process.exit(0));
