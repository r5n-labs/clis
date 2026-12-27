import { cliQueries } from "./reference-cli";
import { commandQueries } from "./reference-commands";
import { decisionQueries } from "./reference-decisions";
import { formatQueries } from "./reference-formats";
import { gitQueries } from "./reference-git";
import { journalQueries } from "./reference-journal";
import { type Query, query } from "./reference-kit";
import { lockQueries } from "./reference-locks";
import { markdownQueries } from "./reference-markdown";
import { patternQueries } from "./reference-patterns";
import { processQueries } from "./reference-processes";
import { recordQueries } from "./reference-records";
import { settingsQueries } from "./reference-settings";
import { shellQueries } from "./reference-shell";
import { signingQueries } from "./reference-signing";
import { storeQueries } from "./reference-store";
import { textQueries } from "./reference-text";
import { trustQueries } from "./reference-trust";
import { valueQueries } from "./reference-values";
import { yamlQueries } from "./reference-yaml";

const queries: Record<string, Query> = {
  ...cliQueries,
  ...commandQueries,
  ...decisionQueries,
  ...formatQueries,
  ...gitQueries,
  ...journalQueries,
  ...lockQueries,
  ...markdownQueries,
  ...patternQueries,
  ...processQueries,
  ...recordQueries,
  ...settingsQueries,
  ...shellQueries,
  ...signingQueries,
  ...storeQueries,
  ...textQueries,
  ...trustQueries,
  ...valueQueries,
  ...yamlQueries,
};
const answer = queries[query];
if (!answer) throw new Error(`Unknown query ${query}, expected one of ${Object.keys(queries).join(", ")}`);
process.stdout.write(await answer(), () => process.exit(0));
